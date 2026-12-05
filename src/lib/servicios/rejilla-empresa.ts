import { and, desc, eq, inArray } from "drizzle-orm";
import sharp from "sharp";
import { z } from "zod";
import type { Ejecutor } from "@/db";
import { clientes, expedientes, marcas, modelos, rejillaEmpresaPaginas, rejillasEmpresa } from "@/db/schema";
import { HttpError } from "@/lib/auth/sesion";
import { CONCEPTOS_EMPRESA, cruzarRejilla, esFormatoAntiguo, esFormatoNuevo, estadoRejilla, importeDeFilaAntigua, importesDeLineasAntiguas, lecturaAntigua, leerRejillaEmpresa, type ClaveConcepto, type DatosApp, type EstadoRejilla, type LecturaEmpresa, type LineaCruce, type ValidacionLinea } from "@/lib/rejilla/formato-empresa";
import { crearConceptoMes, listarConceptosMes } from "./conceptos-mes";
import { esAnulado } from "@/lib/anulados";
import { mesesEsperados } from "@/lib/cotejo-pagos";
import { avisarCochesQueFaltan, datosCotejo } from "./cotejo";
import { calcularVendedorMes } from "./liquidaciones";
import { MAX_BYTES_OCR, enCola, imagenesDePdf, ocrImagenes, tipoDeFichero } from "./ocr";
import { cargarAjustesOcr } from "./ocr-ajustes";
import { leerMatriculasDeImagen } from "./ocr-rejilla";

/**
 * Rejilla de la empresa del formato nuevo, escaneada: se lee por OCR (girando cada cara hasta dejarla derecha), se guarda con el
 * escaneo y se cruza con lo que calcula la app. El vendedor valida cada línea que no cuadra: «correcto» o «aparcado» con una nota.
 */

/* ---------------- Lectura (OCR) ---------------- */

/** Cuántas líneas tienen pinta de ser de la rejilla leídas en el sentido correcto (empiezan por una etiqueta conocida). */
function puntuacion(lineas: string[]): number {
  const re = /^[\W_iIl¡!]*(\d{4}\s?[BCDFGHJKLMNPRSTVWXYZ]{3}\b|VN\s+(Renault|Dacia)|[ABCD]\s*[•·.:]|Tabla\s+volumen|TOTAL\s+A|Calidad|Acci[oó]n|Concepto|Matr[ií]cula|\d\.\s+[A-ZÁÉÍÓÚ]|Mes\s+de|Financiadas|Ventas\s+base|TI\s+total|Comercial|Centro)/i;
  // Leída en el sentido correcto, las filas de las tablas salen enteras: varias cantidades (o matrículas) en la misma línea
  const filasEnteras = lineas.filter((l) => (l.match(/\d+,\d{2}/g) ?? []).length >= 2 || (l.match(/\d{4}\s?[BCDFGHJKLMNPRSTVWXYZ]{3}\b/g) ?? []).length >= 2).length;
  return lineas.filter((l) => re.test(l)).length + 2 * filasEnteras;
}

/** Lee una cara: prueba los cuatro giros y se queda con el que mejor lee. Devuelve la imagen ya derecha y sus líneas. */
async function leerCara(original: Buffer): Promise<{ imagen: Buffer; lineas: string[] }> {
  // Las fotos del móvil traen el giro en los datos EXIF: primero se aplica, para que «0°» sea la foto tal como se ve
  const img = await sharp(original, { failOn: "none" }).rotate().png().toBuffer();
  let mejor: { imagen: Buffer; lineas: string[]; puntos: number } | null = null;
  for (const giro of [0, 270, 90, 180]) {
    const imagen = giro === 0 ? img : await sharp(img, { failOn: "none" }).rotate(giro).png().toBuffer();
    const lineas = (await ocrImagenes([imagen], { columnas: true, motorElegido: true })).map((l) => l.texto);
    const puntos = puntuacion(lineas);
    if (!mejor || puntos > mejor.puntos) mejor = { imagen, lineas, puntos };
    if (puntos >= 12) break;
  }
  if (!mejor) throw new HttpError(500, "No se ha podido leer la página.");
  return mejor;
}

async function leerFichero(datos: Buffer): Promise<{ lectura: LecturaEmpresa; paginas: Buffer[] }> {
  if (datos.length === 0) throw new HttpError(400, "El fichero está vacío.");
  if (datos.length > MAX_BYTES_OCR) throw new HttpError(413, "El fichero es demasiado grande.");
  const tipo = tipoDeFichero(datos);
  if (!tipo) throw new HttpError(415, "Formato no admitido: sube el PDF escaneado o una foto (PNG, JPG).");
  return enCola(async () => {
    await cargarAjustesOcr();
    const imagenes = tipo === "pdf" ? (await imagenesDePdf(datos)).imagenes : [datos];
    const caras: { imagen: Buffer; lineas: string[] }[] = [];
    for (const img of imagenes.slice(0, 6)) caras.push(await leerCara(img));
    const lineas = caras.flatMap((c) => c.lineas);
    let lectura: LecturaEmpresa;
    if (esFormatoAntiguo(lineas)) {
      // Rejilla antigua («Resultado PROPIO»): matrículas e importe de cada fila con el lector de su cuadrícula, celda a celda
      const filas: { matricula: string; importe: number | null }[] = [];
      let mes: string | null = null;
      for (const img of imagenes.slice(0, 6)) {
        const h = await leerMatriculasDeImagen(img);
        mes = mes ?? h.mes ?? null;
        for (const m of h.matriculas) if (m.matricula.trim()) filas.push({ matricula: m.matricula, importe: m.importe ?? null });
      }
      // Si el lector de la cuadrícula no ha sacado el importe de una fila, se busca en el texto: primero en la línea de su matrícula y,
      // si ninguno sale así, en la línea «IMPORTE» (mismo orden que las matrículas)
      for (const f of filas) if (f.importe === null) f.importe = importeDeFilaAntigua(lineas, f.matricula);
      if (filas.length > 0 && filas.every((f) => f.importe === null)) {
        const delTexto = importesDeLineasAntiguas(lineas, filas.length);
        if (delTexto) delTexto.forEach((v, i) => (filas[i].importe = v));
      }
      lectura = lecturaAntigua(mes, filas);
    } else if (esFormatoNuevo(lineas)) lectura = leerRejillaEmpresa(lineas);
    else throw new HttpError(422, "Este documento no parece una rejilla de comisiones (ni la antigua «Resultado PROPIO» ni la nueva «Liquidación de comisiones»). Comprueba que has subido el archivo correcto.");
    const paginas = await Promise.all(caras.map((c) => sharp(c.imagen, { failOn: "none" }).resize({ width: 2000, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()));
    return { lectura, paginas };
  }, 5 * 60_000);
}

/* ---------------- Lo que calcula la app ---------------- */

/** Color de cada marca (nombre en minúsculas → #RRGGBB), el mismo de la cápsula de «Marca y modelo» en la lista de expedientes. */
async function coloresDeMarcas(ej: Ejecutor): Promise<Record<string, string>> {
  const filas = await ej.select({ nombre: marcas.nombre, color: marcas.color }).from(marcas);
  return Object.fromEntries(filas.filter((f) => f.color).map((f) => [f.nombre.trim().toLowerCase(), f.color as string]));
}

/**
 * Sin plan de comisiones ese mes (rejillas antiguas de meses anteriores a la app) no hay importes que comparar, pero sí se pueden cotejar
 * las matrículas: los coches que debían venir en la rejilla de ese mes según sus fechas (como en «Mi mes»).
 */
async function cochesEsperadosSinPlan(ej: Ejecutor, idUsuario: number, mes: string): Promise<DatosApp> {
  const d = await datosCotejo(ej, idUsuario);
  const coloresMarca = await coloresDeMarcas(ej);
  const coches = d.coches
    .filter((c) => c.id_expediente !== null && !c.deshabilitado && !esAnulado(c.estado) && !c.no_se_cobra && mesesEsperados(c).includes(mes))
    .map((c) => ({ idExpediente: c.id_expediente as number, matricula: c.matricula || null, marca: c.marca || null, cliente: c.cliente || "Sin cliente", vehiculo: [c.marca, c.modelo].filter(Boolean).join(" ") || "sin modelo", financiado: false, importeCoche: null, marcaColor: coloresMarca[(c.marca ?? "").trim().toLowerCase()] ?? null }));
  const conceptos = Object.fromEntries(CONCEPTOS_EMPRESA.map((c) => [c.clave, { unidades: null, importe: 0 }])) as DatosApp["conceptos"];
  return { coches, conceptos, realizacion: { renault: 0, dacia: 0, vo: 0, financiadas: 0, ventasBase: 0, tiTotal: null, escalon: 0 }, total: 0, coloresMarca };
}

export async function datosAppDelMes(ej: Ejecutor, idUsuario: number, mes: string, sinPlanSoloCoches = false): Promise<DatosApp | null> {
  const r = await calcularVendedorMes(ej, idUsuario, mes);
  if (!r || r.idPlan === null) return sinPlanSoloCoches ? cochesEsperadosSinPlan(ej, idUsuario, mes) : null;
  const ids = r.lineas.map((l) => l.idExpediente);
  const info = ids.length
    ? await ej
        .select({ id: expedientes.idExpediente, matricula: expedientes.matricula, cliente: clientes.nombre, marca: marcas.nombre, marcaColor: marcas.color, modelo: modelos.nombreModelo })
        .from(expedientes)
        .leftJoin(clientes, eq(clientes.id, expedientes.idCliente))
        .leftJoin(modelos, eq(modelos.idModelo, expedientes.idModelo))
        .leftJoin(marcas, eq(marcas.idMarca, modelos.marcaId))
        .where(inArray(expedientes.idExpediente, ids))
    : [];
  const de = new Map(info.map((i) => [i.id, i]));
  const financiado = new Map(r.tasaCoches.map((t) => [t.idExpediente, t.financiado]));
  const esDe = (id: number, re: RegExp) => re.test(de.get(id)?.marca ?? "");
  const importeCoche = (l: (typeof r.lineas)[number]) => l.conceptos.filter((c) => c.concepto === "coche_vn" || c.concepto === "vo").reduce((t, c) => t + c.importe, 0);
  const conceptos = Object.fromEntries(CONCEPTOS_EMPRESA.map((c) => [c.clave, { unidades: c.porUnidad ? 0 : null, importe: 0 }])) as Record<ClaveConcepto, { unidades: number | null; importe: number }>;
  const sumar = (clave: ClaveConcepto, importe: number, unidad = false) => {
    conceptos[clave].importe += importe;
    if (unidad && conceptos[clave].unidades !== null) conceptos[clave].unidades = (conceptos[clave].unidades ?? 0) + 1;
  };
  const coches: DatosApp["coches"] = [];
  let renault = 0;
  let dacia = 0;
  let vo = 0;
  for (const l of r.lineas) {
    const i = de.get(l.idExpediente);
    if (l.cuenta) {
      coches.push({ idExpediente: l.idExpediente, matricula: i?.matricula ?? null, marca: i?.marca ?? null, cliente: i?.cliente?.trim() || "Sin cliente", vehiculo: [i?.marca, i?.modelo].filter(Boolean).join(" ") || "sin modelo", financiado: financiado.get(l.idExpediente) ?? false, importeCoche: importeCoche(l), marcaColor: i?.marcaColor ?? null });
      if (l.clase === "VO") vo++;
      else if (esDe(l.idExpediente, /renault/i)) renault++;
      else if (esDe(l.idExpediente, /dacia/i)) dacia++;
    }
    for (const c of l.conceptos) {
      if (c.importe === 0) continue;
      if (c.concepto === "coche_vn") sumar(esDe(l.idExpediente, /dacia/i) ? "volumen_dacia" : "volumen_renault", c.importe, true);
      else if (c.concepto === "vo") sumar("vo", c.importe, true);
      else if (c.concepto === "preference") sumar("preference", c.importe, true);
      else if (c.concepto === "financiacion") sumar(esDe(l.idExpediente, /dacia/i) ? "plus_dacia" : "otras_financieras", c.importe, true);
      else if (c.concepto === "especial" || c.concepto === "regla") sumar("acciones", c.importe);
    }
  }
  for (const c of r.conceptosMes) sumar(c.tipo === "servicios" ? "servicios" : c.tipo === "calidad" ? "acciones" : c.tipo === "regularizacion" ? "regularizacion" : "otros", c.importe);
  // Lo que no encaja en ninguna línea de la hoja (otras columnas, penalización…) va a «Otros ajustes», para que la suma dé el neto
  const asignado = Object.values(conceptos).reduce((s, c) => s + c.importe, 0);
  if (asignado !== r.neto) conceptos.otros.importe += r.neto - asignado;
  // La empresa calcula la TI total sumando las de cada marca (el numerador por fecha de financiación, como la app en cada marca)
  const g = r.tasaIntervencion.reduce((t, m) => ({ numerador: t.numerador + m.numerador, denominador: t.denominador + m.denominador }), { numerador: 0, denominador: 0 });
  return {
    coches,
    conceptos,
    realizacion: { renault, dacia, vo, financiadas: g.numerador, ventasBase: g.denominador, tiTotal: g.denominador ? Math.round((g.numerador * 1000) / g.denominador) : null, escalon: r.tramo },
    total: r.neto,
    coloresMarca: await coloresDeMarcas(ej),
  };
}

/* ---------------- Guardar, listar, detalle ---------------- */

const mesRe = /^\d{4}-(0[1-9]|1[0-2])$/;

export interface ResumenRejillaEmpresa {
  id: number;
  mes: string;
  nombreArchivo: string;
  estado: EstadoRejilla | "sin_plan";
  pendientes: number;
  aparcadas: number;
  problemas: number;
  totalHoja: number | null;
  totalApp: number | null;
  actualizadaEn: string;
  /** Cuándo la validó el vendedor (null = aún no): solo las validadas cuentan como comisionadas en el cotejo. */
  validadaEn: string | null;
}

export interface DetalleRejillaEmpresa extends ResumenRejillaEmpresa {
  idUsuario: number;
  paginas: number;
  lectura: LecturaEmpresa;
  lineas: LineaCruce[];
  validaciones: Record<string, ValidacionLinea>;
}

/** Lee y guarda la rejilla (si ya había una de ese mes, la sustituye). El mes sale de la hoja; si no se lee, el que se indique. */
export async function subirRejillaEmpresa(ej: Ejecutor, idUsuario: number, datos: Buffer, nombreArchivo: string, mesIndicado: string | null): Promise<{ id: number; mes: string }> {
  const { lectura, paginas } = await leerFichero(datos);
  const mes = lectura.mes ?? mesIndicado;
  if (!mes || !mesRe.test(mes)) throw new HttpError(422, "No he podido leer el mes de la rejilla: elige el mes y vuelve a subirla.");
  const res = await ej.transaction(async (tx) => {
    await tx.delete(rejillasEmpresa).where(and(eq(rejillasEmpresa.idUsuario, idUsuario), eq(rejillasEmpresa.mes, mes)));
    const [fila] = await tx.insert(rejillasEmpresa).values({ idUsuario, mes, nombreArchivo: nombreArchivo.slice(0, 255), archivo: datos, lecturaOcr: lectura, lectura }).returning({ id: rejillasEmpresa.id });
    if (paginas.length) await tx.insert(rejillaEmpresaPaginas).values(paginas.map((imagen, n) => ({ idRejilla: fila.id, n: n + 1, imagen })));
    return { id: fila.id, mes };
  });
  // Como al guardar una rejilla antigua: aviso en la campana si faltan coches que debían venir este mes
  await avisarCochesQueFaltan(ej, idUsuario, mes);
  return res;
}

type FilaRejilla = Omit<typeof rejillasEmpresa.$inferSelect, "archivo">;
const columnas = {
  id: rejillasEmpresa.id,
  idUsuario: rejillasEmpresa.idUsuario,
  mes: rejillasEmpresa.mes,
  nombreArchivo: rejillasEmpresa.nombreArchivo,
  lecturaOcr: rejillasEmpresa.lecturaOcr,
  lectura: rejillasEmpresa.lectura,
  validaciones: rejillasEmpresa.validaciones,
  creadaEn: rejillasEmpresa.creadaEn,
  actualizadaEn: rejillasEmpresa.actualizadaEn,
  validadaEn: rejillasEmpresa.validadaEn,
};

async function cruce(ej: Ejecutor, f: FilaRejilla): Promise<{ resumen: ResumenRejillaEmpresa; lineas: LineaCruce[] }> {
  const lectura = f.lectura as LecturaEmpresa;
  const app = await datosAppDelMes(ej, f.idUsuario, f.mes, lectura.formato === "antiguo");
  const base = { id: f.id, mes: f.mes, nombreArchivo: f.nombreArchivo, totalHoja: lectura.total, actualizadaEn: f.actualizadaEn.toISOString(), validadaEn: f.validadaEn ? f.validadaEn.toISOString() : null };
  if (!app) return { resumen: { ...base, estado: f.validadaEn ? "validada" : "sin_plan", pendientes: 0, aparcadas: 0, problemas: 0, totalApp: null }, lineas: [] };
  const lineas = cruzarRejilla(lectura, app);
  const e = estadoRejilla(lineas, f.validaciones);
  // La validación la hace el vendedor: mientras no la valide, como mucho está «revisada»
  // En la antigua se compara la suma de la comisión de los coches (y sin plan ese mes la app no tiene importes)
  const totalApp = lectura.formato === "antiguo" ? (app.coches.some((c) => c.importeCoche === null) ? null : app.coches.reduce((t, c) => t + (c.importeCoche ?? 0), 0)) : app.total;
  return { resumen: { ...base, ...e, estado: f.validadaEn ? "validada" : e.estado, totalApp }, lineas };
}

export async function listarRejillasEmpresa(ej: Ejecutor, idUsuario: number): Promise<ResumenRejillaEmpresa[]> {
  const filas = await ej.select(columnas).from(rejillasEmpresa).where(eq(rejillasEmpresa.idUsuario, idUsuario)).orderBy(desc(rejillasEmpresa.mes));
  const res: ResumenRejillaEmpresa[] = [];
  for (const f of filas) res.push((await cruce(ej, f)).resumen);
  return res;
}

async function filaPropia(ej: Ejecutor, idUsuario: number, id: number): Promise<FilaRejilla> {
  const [f] = await ej.select(columnas).from(rejillasEmpresa).where(and(eq(rejillasEmpresa.id, id), eq(rejillasEmpresa.idUsuario, idUsuario)));
  if (!f) throw new HttpError(404, "Rejilla no encontrada");
  return f;
}

export async function detalleRejillaEmpresa(ej: Ejecutor, idUsuario: number, id: number): Promise<DetalleRejillaEmpresa> {
  const f = await filaPropia(ej, idUsuario, id);
  const { resumen, lineas } = await cruce(ej, f);
  const paginas = await ej.select({ n: rejillaEmpresaPaginas.n }).from(rejillaEmpresaPaginas).where(eq(rejillaEmpresaPaginas.idRejilla, id));
  return { ...resumen, idUsuario: f.idUsuario, paginas: paginas.length, lectura: f.lectura as LecturaEmpresa, lineas, validaciones: f.validaciones };
}

export async function paginaRejillaEmpresa(ej: Ejecutor, idUsuario: number, id: number, n: number): Promise<Buffer> {
  await filaPropia(ej, idUsuario, id);
  const [p] = await ej.select({ imagen: rejillaEmpresaPaginas.imagen }).from(rejillaEmpresaPaginas).where(and(eq(rejillaEmpresaPaginas.idRejilla, id), eq(rejillaEmpresaPaginas.n, n)));
  if (!p) throw new HttpError(404, "Página no encontrada");
  return p.imagen;
}

export async function borrarRejillaEmpresa(ej: Ejecutor, idUsuario: number, id: number): Promise<void> {
  const f = await filaPropia(ej, idUsuario, id);
  await ej.delete(rejillasEmpresa).where(eq(rejillasEmpresa.id, id));
  await avisarCochesQueFaltan(ej, idUsuario, f.mes);
}

/* ---------------- Validar y corregir ---------------- */

const esquemaValidacion = z.object({
  clave: z.string().min(1).max(120),
  decision: z.enum(["correcto", "aparcado"]).nullable(),
  nota: z.string().trim().max(2000).default(""),
});

/** Marca una línea como «correcto» o «aparcado» (con nota), o la deja otra vez sin decidir (decision = null). */
export async function validarLinea(ej: Ejecutor, idUsuario: number, id: number, entrada: unknown): Promise<void> {
  const d = esquemaValidacion.parse(entrada);
  const estabaValidada = await ej.transaction(async (tx) => {
    const f = await filaPropia(tx, idUsuario, id);
    const v = { ...f.validaciones };
    if (d.decision === null) delete v[d.clave];
    else v[d.clave] = { decision: d.decision, nota: d.nota, en: new Date().toISOString() };
    // Cambiar una decisión obliga a volver a validar la rejilla
    await tx.update(rejillasEmpresa).set({ validaciones: v, actualizadaEn: new Date(), validadaEn: null }).where(eq(rejillasEmpresa.id, id));
    return f.validadaEn ? f.mes : null;
  });
  // Si estaba validada, sus coches dejan de contar como comisionados: se actualiza el aviso de coches que faltan
  if (estabaValidada) await avisarCochesQueFaltan(ej, idUsuario, estabaValidada);
}

const centimos = z.number().int().min(-100_000_000).max(100_000_000).nullable();
const esquemaLectura = z.object({
  formato: z.enum(["nuevo", "antiguo"]).optional(),
  mes: z.string().regex(mesRe).nullable(),
  comercial: z.string().max(200).nullable(),
  realizacion: z.object({
    renault: z.number().int().min(0).max(999).nullable(),
    dacia: z.number().int().min(0).max(999).nullable(),
    vo: z.number().int().min(0).max(999).nullable(),
    financiadas: z.number().int().min(0).max(999).nullable(),
    ventasBase: z.number().int().min(0).max(999).nullable(),
    tiTotal: z.number().int().min(0).max(1000).nullable(),
    escalon: z.number().int().min(-10).max(10).nullable(),
  }),
  conceptos: z.array(z.object({ clave: z.enum(CONCEPTOS_EMPRESA.map((c) => c.clave) as [ClaveConcepto, ...ClaveConcepto[]]), unidades: z.number().int().min(0).max(999).nullable(), porUnidad: centimos, importe: centimos })).max(20),
  acciones: z.array(z.object({ concepto: z.string().max(300), importe: centimos })).max(50),
  total: centimos,
  coches: z
    .array(
      z.object({
        matricula: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{4,10}$/, "Matrícula no válida"),
        clase: z.enum(["VN", "VO"]).nullable(),
        marcaModelo: z.string().max(200),
        fecha: z.string().max(20).nullable(),
        cliente: z.string().max(200),
        financiado: z.boolean().nullable(),
        importe: centimos.optional(),
      }),
    )
    .max(300),
});

/** Guarda las correcciones a lo leído por OCR (lo original se conserva aparte). */
export async function corregirLectura(ej: Ejecutor, idUsuario: number, id: number, entrada: unknown): Promise<void> {
  const lectura = esquemaLectura.parse(entrada);
  const f = await filaPropia(ej, idUsuario, id);
  // Si cambia lo leído, hay que volver a revisarla y validarla
  await ej.update(rejillasEmpresa).set({ lectura, actualizadaEn: new Date(), validadaEn: null }).where(eq(rejillasEmpresa.id, id));
  await avisarCochesQueFaltan(ej, idUsuario, f.mes);
}

/**
 * El vendedor valida la rejilla tras revisarla (o deshace la validación). Solo se puede validar si no queda ninguna línea sin decidir.
 * Desde ese momento sus coches cuentan como comisionados en el cotejo de pagos.
 */
export async function validarRejillaEmpresa(ej: Ejecutor, idUsuario: number, id: number, validada: boolean): Promise<void> {
  const f = await filaPropia(ej, idUsuario, id);
  if (validada) {
    const { resumen } = await cruce(ej, f);
    if (resumen.pendientes > 0) throw new HttpError(409, `Quedan ${resumen.pendientes} línea(s) sin decidir: dalas por buenas o apárcalas antes de validar.`);
  }
  await ej.update(rejillasEmpresa).set({ validadaEn: validada ? new Date() : null, actualizadaEn: new Date() }).where(eq(rejillasEmpresa.id, id));
  await avisarCochesQueFaltan(ej, idUsuario, f.mes);
}

/** Pasa la venta de servicios y la calidad de la hoja a los «conceptos del mes» de la app (sin duplicar los que ya estén). */
export async function pasarAdicionales(ej: Ejecutor, idUsuario: number, id: number): Promise<{ creados: number }> {
  const f = await filaPropia(ej, idUsuario, id);
  const lectura = f.lectura as LecturaEmpresa;
  const existentes = await listarConceptosMes(ej, idUsuario, f.mes);
  const ya = (tipo: string, importe: number) => existentes.some((c) => c.tipo === tipo && c.importe === importe);
  const nuevos: { tipo: "servicios" | "calidad"; concepto: string; importe: number }[] = [];
  const servicios = lectura.conceptos.find((c) => c.clave === "servicios")?.importe ?? null;
  if (servicios && !ya("servicios", servicios)) nuevos.push({ tipo: "servicios", concepto: "Según la rejilla de la empresa", importe: servicios });
  for (const a of lectura.acciones) if (/calidad/i.test(a.concepto) && a.importe && !ya("calidad", a.importe)) nuevos.push({ tipo: "calidad", concepto: a.concepto, importe: a.importe });
  for (const n of nuevos) await crearConceptoMes(ej, idUsuario, { mes: f.mes, ...n, notas: "Pasado desde la rejilla escaneada" });
  return { creados: nuevos.length };
}

