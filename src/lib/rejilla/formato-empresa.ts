import { euros } from "@/lib/formato";
import { normalizarMatricula } from "./analizar";

/**
 * Rejilla de comisiones de la empresa en el formato nuevo (desde octubre de 2026): «Liquidación de comisiones» en dos caras.
 * Cara 1: realización del mes y cálculo de la comisión por conceptos (A volumen, B VO, C financiación, D servicios, acciones…).
 * Cara 2: detalle de acciones y calidad, pedidos del mes (informativo) y los vehículos que computan.
 *
 * Aquí solo se interpreta el texto ya leído por OCR (líneas de cada cara, ya derechas) y se cruza con lo que calcula la app.
 * Es código puro: no lee ficheros ni la base de datos.
 */

export const CONCEPTOS_EMPRESA = [
  { clave: "volumen_renault", etiqueta: "A · Tabla volumen Renault", patron: /tabla\s+volumen\s+renault/i, porUnidad: true },
  { clave: "volumen_dacia", etiqueta: "A · Tabla volumen Dacia", patron: /tabla\s+volumen\s+dacia/i, porUnidad: true },
  { clave: "vo", etiqueta: "B · VO vendidos", patron: /\bB\b\W*VO\s+vendidos/i, porUnidad: true },
  { clave: "preference", etiqueta: "C · Preference / Leasing / Fidelity", patron: /preference\s*\/\s*leasing/i, porUnidad: true },
  { clave: "plus_dacia", etiqueta: "C · Plus Dacia VN financiado", patron: /plus\s+dacia/i, porUnidad: true },
  { clave: "otras_financieras", etiqueta: "C · Otras financieras no MFS", patron: /otras\s+financieras/i, porUnidad: true },
  { clave: "servicios", etiqueta: "D · Venta de servicios", patron: /venta\s+de\s+servicios/i, porUnidad: false },
  { clave: "acciones", etiqueta: "Acciones del mes + calidad", patron: /acciones\s+del\s+mes\s*\+?\s*calidad/i, porUnidad: false },
  { clave: "regularizacion", etiqueta: "Regularización mes anterior", patron: /regularizaci[oó]n\s+mes\s+anterior/i, porUnidad: false },
  { clave: "otros", etiqueta: "Otros ajustes", patron: /otros\s+ajustes/i, porUnidad: false },
] as const;
export type ClaveConcepto = (typeof CONCEPTOS_EMPRESA)[number]["clave"];

export interface ConceptoLeido {
  clave: ClaveConcepto;
  unidades: number | null;
  /** €/unidad en céntimos (solo en los conceptos por unidad). */
  porUnidad: number | null;
  /** Importe en céntimos; null si no se ha podido leer. */
  importe: number | null;
}

export interface CocheLeido {
  matricula: string;
  clase: "VN" | "VO" | null;
  marcaModelo: string;
  fecha: string | null;
  cliente: string;
  /** Columna «Financiado MFS»: true (SI), false (NO) o null si no se ha podido leer. */
  financiado: boolean | null;
  /** Solo en la rejilla antigua: importe de la fila (comisión del coche), en céntimos. */
  importe?: number | null;
}

export interface AccionLeida {
  concepto: string;
  importe: number | null;
}

/** nuevo: «Liquidación de comisiones» por conceptos (desde octubre de 2026) · antiguo: «Resultado PROPIO», un importe por coche. */
export type FormatoRejilla = "nuevo" | "antiguo";

export interface LecturaEmpresa {
  /** Sin valor en lo guardado antes de admitir la rejilla antigua: es la nueva. */
  formato?: FormatoRejilla;
  mes: string | null;
  comercial: string | null;
  realizacion: {
    renault: number | null;
    dacia: number | null;
    vo: number | null;
    financiadas: number | null;
    ventasBase: number | null;
    /** TI total en décimas de % (92,9 % → 929). */
    tiTotal: number | null;
    escalon: number | null;
  };
  conceptos: ConceptoLeido[];
  acciones: AccionLeida[];
  total: number | null;
  coches: CocheLeido[];
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const sinAcentos = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Importes con céntimos de una línea («2.043,00 €», «360.00 €», «80,00 €») en céntimos, en el orden en que aparecen. */
export function eurosDeTexto(t: string): number[] {
  const res: number[] = [];
  for (const m of t.matchAll(/(\d{1,3}(?:\.\d{3})+|\d+)[,.](\d{2})(?!\d)\s*€/g)) res.push(Number(m[1].replace(/\./g, "")) * 100 + Number(m[2]));
  return res;
}

const entero = (t: string | undefined): number | null => (t === undefined ? null : Number(t));

/** Busca la primera línea que cumple el patrón y devuelve el primer grupo. */
function primero(lineas: string[], re: RegExp): string | undefined {
  for (const l of lineas) {
    const m = l.match(re);
    if (m) return m[1];
  }
  return undefined;
}

/** «Mes de realización: OCTUBRE 2026» → «2026-10». */
export function mesDeRejilla(lineas: string[]): string | null {
  for (const l of lineas) {
    const m = sinAcentos(l).match(/mes\s+de\s+realizacion\W*([a-z]+)\s+(\d{4})/i);
    if (m) {
      const i = MESES.indexOf(m[1].toLowerCase());
      if (i >= 0) return `${m[2]}-${String(i + 1).padStart(2, "0")}`;
    }
  }
  return null;
}

/** Corta la línea donde empieza la columna «Base» (la explicación), para no confundir sus importes con los del concepto. */
const CORTE_BASE = /(solo\s+con|VN\s+(renault|dacia)\s*x|penetraci[oó]n|detalle\s+en|\b1\s*[°º.]|%\s*si\s+TI|si\s+TI\s*[<>≥≤])/i;

function leerConcepto(linea: string, def: (typeof CONCEPTOS_EMPRESA)[number]): ConceptoLeido {
  const desde = linea.search(def.patron);
  const resto = linea.slice(desde).replace(def.patron, "");
  const corte = resto.search(CORTE_BASE);
  const util = corte >= 0 ? resto.slice(0, corte) : resto;
  const euros = eurosDeTexto(util);
  const antesDelEuro = util.split(/\d+[,.]\d{2}\s*€/)[0] ?? "";
  // Las unidades son un número suelto (no un importe ni un porcentaje como «65 %»)
  const u = antesDelEuro.match(/(?<![\d,.])(\d{1,3})(?![\d,.]*\s*[€%])/);
  const unidades = u ? Number(u[1]) : null;
  if (!def.porUnidad) return { clave: def.clave, unidades: null, porUnidad: null, importe: euros.at(-1) ?? (/\s-\s*$|\s-\s/.test(util) ? 0 : null) };
  if (euros.length >= 2) return { clave: def.clave, unidades, porUnidad: euros[0], importe: euros[euros.length - 1] };
  // Un solo importe: con unidades es el total si cuadra con unidades × precio; sin unidades es el precio por unidad y el importe es 0 («-»)
  if (euros.length === 1) return unidades === null ? { clave: def.clave, unidades: 0, porUnidad: euros[0], importe: 0 } : { clave: def.clave, unidades, porUnidad: null, importe: euros[0] };
  return { clave: def.clave, unidades, porUnidad: null, importe: /(^|\s)-(\s|$)/.test(util) ? 0 : null };
}

const RE_MATRICULA = /(?<![A-Z0-9])(\d{4})\s?([BCDFGHJKLMNPRSTVWXYZ]{3})(?![A-Z0-9])/;

function leerCoche(linea: string): CocheLeido | null {
  const t = linea.toUpperCase();
  const m = t.match(RE_MATRICULA);
  if (!m || m.index === undefined || m.index > 6) return null;
  let resto = linea.slice(m.index + m[0].length);
  const clase = resto.toUpperCase().match(/V([NO])\b/);
  if (clase?.index !== undefined) resto = resto.slice(clase.index + clase[0].length);
  const f = resto.match(/(\d{2}\/\d{2}\/\d{4})/);
  const marcaModelo = (f?.index !== undefined ? resto.slice(0, f.index) : resto).replace(/[•·]/g, "·").replace(/\s+/g, " ").trim();
  let cliente = f?.index !== undefined ? resto.slice(f.index + f[0].length) : "";
  let financiado: boolean | null = null;
  const fin = cliente.match(/(?:^|[\s;,|\\!]+)[|I!;\\,]?(S[IÍ1]|NO)\s*$/i);
  if (fin?.index !== undefined) {
    financiado = !/^NO$/i.test(fin[1]);
    cliente = cliente.slice(0, fin.index);
  }
  return {
    matricula: normalizarMatricula(m[1] + m[2]),
    clase: clase ? (clase[1] === "N" ? "VN" : "VO") : null,
    marcaModelo,
    fecha: f ? f[1] : null,
    cliente: cliente.replace(/[|;\\]+/g, " ").replace(/\s+/g, " ").trim(),
    financiado,
  };
}

/** ¿Es la rejilla nueva? Lleva su título o, al menos, varios de sus conceptos o la lista de vehículos que computan. */
export function esFormatoNuevo(lineas: string[]): boolean {
  const texto = lineas.join(" ");
  if (/liquidaci[oó]n\s+de\s+comisiones|veh[ií]culos\s+que\s+computan/i.test(texto)) return true;
  return CONCEPTOS_EMPRESA.filter((c) => c.patron.test(texto)).length >= 3;
}

/** ¿Es la rejilla antigua («Resultado PROPIO», con la columna «Nº FASA / MATRÍCULA» e importe por coche)? */
export function esFormatoAntiguo(lineas: string[]): boolean {
  const texto = lineas.join(" ");
  if (/liquidaci[oó]n\s+de\s+comisiones|veh[ií]culos\s+que\s+computan|tabla\s+volumen/i.test(texto)) return false;
  return /resultado\s+propio|fasa\s*\/\s*matr[ií]cula/i.test(texto);
}

/**
 * Importe de una fila de la rejilla antigua leído del texto: la línea de la matrícula trae «6698NSJ VNR 60,00 60,00» (objetivo propio e
 * importe). Se toma el segundo importe tras la matrícula (o el único si solo hay uno).
 */
export function importeDeFilaAntigua(lineas: string[], matricula: string): number | null {
  const mat = normalizarMatricula(matricula);
  if (!mat) return null;
  for (const l of lineas) {
    const sinEspacios = l.toUpperCase().replace(/\s+/g, "");
    const i = sinEspacios.indexOf(mat);
    if (i < 0) continue;
    // Texto que sigue a la matrícula en la línea original
    const m = l.toUpperCase().match(new RegExp(`${mat.slice(0, 4)}\\s?${mat.slice(4)}(.*)$`));
    const resto = m ? m[1] : "";
    const v = [...resto.matchAll(/(?<![\d,.])(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})(?![\d%])/g)].map((x) => Number(x[1].replace(/\./g, "")) * 100 + Number(x[2]));
    if (v.length >= 2) return v[1];
    if (v.length === 1) return v[0];
  }
  return null;
}

/**
 * Importes de las filas de la rejilla antigua leídos del texto de la hoja (respaldo cuando el lector de la cuadrícula no los saca):
 * la columna «IMPORTE» sale como una línea «IMPORTE 60,00 60,00 20,00 20,00», en el mismo orden que las matrículas.
 */
export function importesDeLineasAntiguas(lineas: string[], n: number): (number | null)[] | null {
  if (n === 0) return null;
  const importes = (t: string) => [...t.matchAll(/(?<![\d,.])(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})(?![\d%])/g)].map((m) => Number(m[1].replace(/\./g, "")) * 100 + Number(m[2]));
  for (const re of [/\bIMPORTE\b(.*)$/i, /OBJETIVO\s+PROPIO\b(.*)$/i]) {
    for (const l of lineas) {
      const m = l.match(re);
      if (!m) continue;
      const v = importes(m[1]);
      if (v.length >= n) return v.slice(0, n);
    }
  }
  return null;
}

/** Lectura de la rejilla antigua a partir de sus matrículas con el importe de cada fila. */
export function lecturaAntigua(mes: string | null, filas: { matricula: string; importe: number | null }[]): LecturaEmpresa {
  const coches: CocheLeido[] = filas.map((f) => ({ matricula: normalizarMatricula(f.matricula), clase: null, marcaModelo: "", fecha: null, cliente: "", financiado: null, importe: f.importe }));
  const conImporte = coches.filter((c) => c.importe !== null && c.importe !== undefined);
  return {
    formato: "antiguo",
    mes,
    comercial: null,
    realizacion: { renault: null, dacia: null, vo: null, financiadas: null, ventasBase: null, tiTotal: null, escalon: null },
    conceptos: CONCEPTOS_EMPRESA.map((d) => ({ clave: d.clave, unidades: null, porUnidad: null, importe: null })),
    acciones: [],
    total: conImporte.length ? conImporte.reduce((s, c) => s + (c.importe ?? 0), 0) : null,
    coches,
  };
}

/** Interpreta las líneas leídas de las dos caras de la rejilla (en orden: primero la cara 1, después la 2). */
export function leerRejillaEmpresa(lineas: string[]): LecturaEmpresa {
  const limpias = lineas.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const conceptos: ConceptoLeido[] = CONCEPTOS_EMPRESA.map((def) => {
    const linea = limpias.find((l) => def.patron.test(l));
    return linea ? leerConcepto(linea, def) : { clave: def.clave, unidades: null, porUnidad: null, importe: null };
  });

  // Sección 3: detalle de acciones y calidad (entre su título y el de la sección 4)
  const acciones: AccionLeida[] = [];
  const i3 = limpias.findIndex((l) => /detalle\s+de\s+acciones/i.test(l));
  if (i3 >= 0) {
    for (const l of limpias.slice(i3 + 1)) {
      if (/pedidos\s+VN|veh[ií]culos\s+que\s+computan|^\s*[45]\s*\./i.test(l)) break;
      const euros = eurosDeTexto(l);
      if (euros.length === 0 || /^concepto\b/i.test(l)) continue;
      const concepto = l.replace(/(\d{1,3}(?:\.\d{3})+|\d+)[,.]\d{2}\s*€.*$/, "").replace(/[|]+/g, " ").trim();
      acciones.push({ concepto, importe: euros.at(-1) ?? null });
    }
  }

  const tiTxt = primero(limpias, /TI\s+total[^%]*?(\d{1,3}[,.]\d)\s*%/i);
  const esc = primero(limpias, /escal[oó]n\s+aplicado\W*(X\s*(?:[+\-−–]\s*\d)?)/i);
  const totalLinea = limpias.find((l) => /total\s+a\s+percibir/i.test(l));
  return {
    formato: "nuevo",
    mes: mesDeRejilla(limpias),
    comercial: primero(limpias, /^comercial\s+(.+?)\s{0,2}(?:N[°º.]\s*comercial|$)/i)?.trim() ?? null,
    realizacion: {
      renault: entero(primero(limpias, /VN\s+Renault\s+matriculados\D{0,3}(\d{1,3})\b/i)),
      dacia: entero(primero(limpias, /VN\s+Dacia\s+matriculados\D{0,3}(\d{1,3})\b/i)),
      vo: entero(primero(limpias, /\bVO\s+vendidos\s+(\d{1,3})\b/i)),
      financiadas: entero(primero(limpias, /financiadas\s+MFS[^\d]{0,20}(\d{1,3})\b/i)),
      ventasBase: entero(primero(limpias, /ventas\s+base\s+TI\D{0,3}(\d{1,3})\b/i)),
      tiTotal: tiTxt ? Math.round(Number(tiTxt.replace(",", ".")) * 10) : null,
      escalon: esc ? Number(esc.replace(/X\s*/i, "").replace(/[−–]/, "-").replace(/\s/g, "") || "0") : null,
    },
    conceptos,
    acciones,
    total: totalLinea ? (eurosDeTexto(totalLinea).at(-1) ?? null) : null,
    coches: limpias.map(leerCoche).filter((c): c is CocheLeido => c !== null),
  };
}

/* ------------------------------------------------------------------ */
/* Cruce con la app                                                     */
/* ------------------------------------------------------------------ */

/** Lo que calcula la app para ese vendedor y mes, ya resumido por coche y por concepto. */
export interface DatosApp {
  /** `importeCoche`: comisión del coche (sin financiación ni bonus), para cotejarla con la rejilla antigua. */
  coches: { idExpediente: number; matricula: string | null; marca: string | null; cliente: string; vehiculo: string; financiado: boolean; importeCoche: number | null; marcaColor?: string | null }[];
  /** Color de cada marca (nombre en minúsculas → #RRGGBB), para pintar también los coches que solo trae la hoja. */
  coloresMarca?: Record<string, string>;
  conceptos: Record<ClaveConcepto, { unidades: number | null; importe: number }>;
  realizacion: { renault: number; dacia: number; vo: number; financiadas: number; ventasBase: number; tiTotal: number | null; escalon: number };
  total: number;
}

export type Bloque = "coches" | "importes" | "adicionales" | "total" | "realizacion";
export type EstadoCruce = "ok" | "distinto" | "falta_en_hoja" | "falta_en_app";

export interface LineaCruce {
  clave: string;
  bloque: Bloque;
  titulo: string;
  hoja: string;
  app: string;
  estado: EstadoCruce;
  /** Diferencia hoja − app en céntimos (importes). */
  diferencia?: number;
  idExpediente?: number;
  detalle?: string;
  /** Solo en las líneas de coches: los datos por separado, para enseñarlos en columnas. */
  coche?: CocheCruce;
  /** Solo en conceptos e importes: unidades y euros por separado. */
  importe?: { unidadesHoja: number | null; unidadesApp: number | null; hoja: number | null; app: number };
}

export interface CocheCruce {
  matricula: string;
  clienteHoja: string | null;
  clienteApp: string | null;
  vehiculoHoja: string | null;
  vehiculoApp: string | null;
  fechaHoja: string | null;
  financiadoHoja: boolean | null;
  financiadoApp: boolean | null;
  /** Rejilla antigua: importe del coche en la hoja y comisión del coche en la app (céntimos). */
  importeHoja?: number | null;
  importeApp?: number | null;
  /** Color de la marca del coche (#RRGGBB), para la cápsula como en la lista de expedientes. */
  marcaColor?: string | null;
}

const eur = (c: number | null): string => (c === null ? "sin leer" : euros(c));
const BLOQUE_DE: Record<ClaveConcepto, Bloque> = {
  volumen_renault: "importes",
  volumen_dacia: "importes",
  vo: "importes",
  preference: "importes",
  plus_dacia: "importes",
  otras_financieras: "importes",
  servicios: "adicionales",
  acciones: "adicionales",
  regularizacion: "adicionales",
  otros: "adicionales",
};

/** Cruza lo leído de la hoja con lo que calcula la app. Primero los coches (lo más importante), después importes, adicionales y realización. */
export function cruzarRejilla(hoja: LecturaEmpresa, app: DatosApp): LineaCruce[] {
  const res: LineaCruce[] = [];
  const antigua = hoja.formato === "antiguo";
  // Color de la marca de un coche que solo trae la hoja: por la primera palabra de «Dacia · Sandero»
  const colorDeHoja = (marcaModelo: string): string | null => app.coloresMarca?.[(marcaModelo.split(/[\s·•-]+/)[0] ?? "").toLowerCase()] ?? null;
  const appPorMat = new Map(app.coches.filter((c) => c.matricula).map((c) => [normalizarMatricula(c.matricula ?? ""), c]));
  const hojaPorMat = new Map(hoja.coches.map((c) => [c.matricula, c]));

  // Coches que cuentan en la app y no están en la hoja: lo que te faltaría por cobrar (van primero)
  for (const c of app.coches) {
    const mat = c.matricula ? normalizarMatricula(c.matricula) : "";
    if (mat && hojaPorMat.has(mat)) continue;
    res.push({
      clave: `coche:${mat || `exp${c.idExpediente}`}`,
      bloque: "coches",
      titulo: `${c.matricula ?? "Sin matrícula"} · ${c.cliente}`,
      hoja: "No está en la hoja",
      app: `${c.vehiculo}${c.financiado ? " · financiado" : ""}`,
      estado: "falta_en_hoja",
      idExpediente: c.idExpediente,
      coche: { matricula: c.matricula ?? "", clienteHoja: null, clienteApp: c.cliente, vehiculoHoja: null, vehiculoApp: c.vehiculo, fechaHoja: null, financiadoHoja: null, financiadoApp: c.financiado, importeHoja: null, importeApp: c.importeCoche, marcaColor: c.marcaColor ?? null },
    });
  }
  for (const h of hoja.coches) {
    const a = appPorMat.get(h.matricula);
    if (!a) {
      res.push({
        clave: `coche:${h.matricula}`,
        bloque: "coches",
        titulo: `${h.matricula} · ${h.cliente || "sin cliente"}`,
        app: "No cuenta en la app este mes",
        estado: "falta_en_app",
        hoja: antigua ? `Importe ${eur(h.importe ?? null)}` : `${h.marcaModelo}${h.financiado === null ? "" : h.financiado ? " · financiado SI" : " · financiado NO"}`,
        coche: { matricula: h.matricula, clienteHoja: h.cliente || null, clienteApp: null, vehiculoHoja: h.marcaModelo || null, vehiculoApp: null, fechaHoja: h.fecha, financiadoHoja: h.financiado, financiadoApp: null, importeHoja: h.importe ?? null, importeApp: null, marcaColor: colorDeHoja(h.marcaModelo) },
      });
      continue;
    }
    const coche = { matricula: h.matricula, clienteHoja: h.cliente || null, clienteApp: a.cliente, vehiculoHoja: h.marcaModelo || null, vehiculoApp: a.vehiculo, fechaHoja: h.fecha, financiadoHoja: h.financiado, financiadoApp: a.financiado, importeHoja: h.importe ?? null, importeApp: a.importeCoche, marcaColor: a.marcaColor ?? colorDeHoja(h.marcaModelo) };
    if (antigua) {
      // Rejilla antigua: se coteja el importe de cada coche con la comisión del coche en la app
      const hImp = h.importe ?? null;
      // Sin plan de comisiones ese mes la app no sabe la comisión del coche: solo se cotejan las matrículas
      const distinto = hImp !== null && a.importeCoche !== null && hImp !== a.importeCoche;
      res.push({
        clave: `coche:${h.matricula}`,
        bloque: "coches",
        titulo: `${h.matricula} · ${a.cliente}`,
        hoja: `Importe ${eur(hImp)}`,
        app: `${a.vehiculo}${a.importeCoche === null ? "" : ` · ${eur(a.importeCoche)}`}`,
        estado: distinto ? "distinto" : "ok",
        idExpediente: a.idExpediente,
        detalle: distinto ? "El importe de la hoja no coincide con la comisión del coche en la app" : hImp === null ? "Importe sin leer en la hoja" : undefined,
        diferencia: hImp === null || a.importeCoche === null ? undefined : hImp - a.importeCoche,
        coche,
      });
      continue;
    }
    const finDistinto = h.financiado !== null && h.financiado !== a.financiado;
    res.push({
      clave: `coche:${h.matricula}`,
      bloque: "coches",
      titulo: `${h.matricula} · ${a.cliente}`,
      hoja: `${h.marcaModelo}${h.financiado === null ? " · financiado: sin leer" : h.financiado ? " · financiado SI" : " · financiado NO"}`,
      app: `${a.vehiculo} · financiado ${a.financiado ? "SI" : "NO"}`,
      estado: finDistinto ? "distinto" : "ok",
      idExpediente: a.idExpediente,
      detalle: finDistinto ? "La columna «Financiado MFS» no coincide con la app" : undefined,
      coche,
    });
  }

  if (antigua) {
    // La antigua solo trae el importe de cada coche: se compara la suma con la de la app (lo demás de la hoja es informativo)
    if (app.coches.some((c) => c.importeCoche === null)) return res; // sin plan: no hay importes con los que comparar
    const sumaApp = app.coches.reduce((t, c) => t + (c.importeCoche ?? 0), 0);
    res.push({ clave: "total", bloque: "total", titulo: "Suma de la comisión de los coches", hoja: eur(hoja.total), app: eur(sumaApp), estado: hoja.total === sumaApp ? "ok" : "distinto", diferencia: hoja.total === null ? undefined : hoja.total - sumaApp, importe: { unidadesHoja: null, unidadesApp: null, hoja: hoja.total, app: sumaApp } });
    return res;
  }

  for (const def of CONCEPTOS_EMPRESA) {
    const h = hoja.conceptos.find((c) => c.clave === def.clave);
    const a = app.conceptos[def.clave];
    const hImp = h?.importe ?? null;
    const unidades = (u: number | null | undefined) => (def.porUnidad && u !== null && u !== undefined ? `${u} × ` : "");
    const ok = hImp !== null ? hImp === a.importe && (!def.porUnidad || h?.unidades === null || h?.unidades === undefined || a.unidades === null || h.unidades === a.unidades) : a.importe === 0;
    res.push({
      clave: `concepto:${def.clave}`,
      bloque: BLOQUE_DE[def.clave],
      titulo: def.etiqueta,
      // Una casilla vacía en un concepto sin unidades (regularización, otros…) es que no hay nada ese mes
      hoja: hImp === null ? (def.porUnidad ? "sin leer" : "vacío") : `${unidades(h?.unidades ?? (hImp === 0 ? 0 : null))}${eur(hImp)}`,
      app: `${unidades(a.unidades)}${eur(a.importe)}`,
      estado: ok ? "ok" : "distinto",
      diferencia: hImp === null ? undefined : hImp - a.importe,
      importe: { unidadesHoja: def.porUnidad ? (h?.unidades ?? (hImp === 0 ? 0 : null)) : null, unidadesApp: def.porUnidad ? a.unidades : null, hoja: hImp, app: a.importe },
    });
  }
  res.push({ clave: "total", bloque: "total", titulo: "TOTAL A PERCIBIR", hoja: eur(hoja.total), app: eur(app.total), estado: hoja.total === app.total ? "ok" : "distinto", diferencia: hoja.total === null ? undefined : hoja.total - app.total, importe: { unidadesHoja: null, unidadesApp: null, hoja: hoja.total, app: app.total } });

  const r = hoja.realizacion;
  const fila = (clave: string, titulo: string, h: number | null, a: number | null, fmt: (n: number) => string = String) =>
    res.push({ clave: `realizacion:${clave}`, bloque: "realizacion", titulo, hoja: h === null ? "sin leer" : fmt(h), app: a === null ? "—" : fmt(a), estado: h !== null && h === a ? "ok" : h === null && (a === 0 || a === null) ? "ok" : "distinto" });
  fila("renault", "VN Renault matriculados", r.renault, app.realizacion.renault);
  fila("dacia", "VN Dacia matriculados", r.dacia, app.realizacion.dacia);
  fila("vo", "VO vendidos", r.vo, app.realizacion.vo);
  fila("financiadas", "Financiadas MFS", r.financiadas, app.realizacion.financiadas);
  fila("ventas_base", "Ventas base TI", r.ventasBase, app.realizacion.ventasBase);
  fila("ti_total", "TI total", r.tiTotal, app.realizacion.tiTotal, (n) => `${(n / 10).toLocaleString("es-ES", { minimumFractionDigits: 1 })} %`);
  fila("escalon", "Escalón aplicado", r.escalon, app.realizacion.escalon, (n) => (n === 0 ? "X" : n > 0 ? `X+${n}` : `X${n}`));
  return res;
}

/* ------------------------------------------------------------------ */
/* Validación de cada línea                                             */
/* ------------------------------------------------------------------ */

export type DecisionLinea = "correcto" | "aparcado";
export interface ValidacionLinea {
  decision: DecisionLinea;
  nota: string;
  en: string;
}
/**
 * pendiente: hay líneas que no cuadran sin decidir · aparcada: alguna aparcada con nota · revisada: todo cuadra o está dado por bueno
 * (falta que el vendedor la valide) · validada: el vendedor la ha validado (solo entonces sus coches cuentan como comisionados).
 */
export type EstadoRejilla = "pendiente" | "aparcada" | "revisada" | "validada";

/** Una línea necesita decisión si no cuadra. La rejilla queda revisada cuando todas cuadran o están dadas por buenas; validarla lo hace el vendedor. */
export function estadoRejilla(lineas: LineaCruce[], validaciones: Record<string, ValidacionLinea>): { estado: EstadoRejilla; pendientes: number; aparcadas: number; problemas: number } {
  const problemas = lineas.filter((l) => l.estado !== "ok");
  const aparcadas = problemas.filter((l) => validaciones[l.clave]?.decision === "aparcado").length;
  const pendientes = problemas.filter((l) => !validaciones[l.clave]).length;
  return { estado: pendientes > 0 ? "pendiente" : aparcadas > 0 ? "aparcada" : "revisada", pendientes, aparcadas, problemas: problemas.length };
}
