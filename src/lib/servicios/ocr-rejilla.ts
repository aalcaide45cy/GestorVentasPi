import sharp from "sharp";
import { cadenaDeMotores, enCola, imagenesDePdf, ocrCeldas, ocrImagenes, tipoDeFichero } from "./ocr";
import { HttpError } from "@/lib/auth/sesion";
import { ajustesOcr, cargarAjustesOcr } from "./ocr-ajustes";

/**
 * Lectura de las matrículas de la rejilla de comisiones escaneada («Resultado PROPIO»): una tabla de varias filas con la
 * columna «Nº FASA / MATRÍCULA». El escáner la deja de lado, con filas amarillas y azules y apuntes a mano; leer la hoja
 * entera con OCR falla en muchas filas. Aquí se localiza la cuadrícula de la tabla y se lee cada celda de la matrícula
 * por separado, limitando los caracteres a los de una matrícula española (cuatro cifras y tres consonantes).
 */

export interface MatriculaLeida {
  /** Matrícula leída; si no es válida es lo que el OCR creyó ver, para que el usuario lo corrija. */
  matricula: string;
  /** Confianza en la lectura (0-100): 95 si dos lecturas distintas coinciden, 0 si no se ha podido leer bien. */
  confianza: number;
  valida: boolean;
  /** Importe de su fila (columna «IMPORTE»), en céntimos; null o ausente si no se ha podido leer. */
  importe?: number | null;
}

export interface LecturaHoja {
  matriculas: MatriculaLeida[];
  /** Giro (grados) que se aplicó a la imagen para dejarla derecha. */
  giro: number;
  /** Mes de la rejilla (AAAA-MM), leído de la fecha que lleva escrita abajo a la izquierda («abril-24»); null si no se ha podido leer. */
  mes?: string | null;
}

const NOMBRES_MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const quitarAcentos = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function distancia(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/** Número de mes (1-12) de una palabra: el nombre completo, una abreviatura de 3 letras o más («abr», «sept») o el nombre con un solo error del OCR («abri1»). */
function mesDePalabra(palabra: string): number | null {
  const p = quitarAcentos(palabra).replace(/[^a-z]/g, "");
  if (p.length < 3) return null;
  const i = NOMBRES_MES.findIndex((m) => m === p || (p.length <= m.length && m.startsWith(p)) || (p.length >= 4 && distancia(p, m) <= 1));
  return i >= 0 ? i + 1 : null;
}

/**
 * Mes (AAAA-MM) de un texto como «abril-24», «Abril 2024», «abr.24» o «04/2024». Devuelve null si no hay una fecha reconocible. Los años de dos
 * cifras son del 2000 en adelante; solo se aceptan del 2015 al 2045 para no confundir cualquier número con un año.
 */
export function mesDeTexto(texto: string): string | null {
  const t = quitarAcentos(texto);
  const anio = (a: string) => {
    const n = a.length === 2 ? 2000 + Number(a) : Number(a);
    return n >= 2015 && n <= 2045 ? n : null;
  };
  for (const m of t.matchAll(/([a-z0-9]{3,12})[\s._/-]*(20\d{2}|\d{2})(?!\d)/g)) {
    const mes = mesDePalabra(m[1]);
    const a = anio(m[2]);
    if (mes && a) return `${a}-${String(mes).padStart(2, "0")}`;
  }
  for (const m of t.matchAll(/(?<!\d)(0?[1-9]|1[0-2])\s*[/.-]\s*(20\d{2}|\d{2})(?!\d)/g)) {
    const a = anio(m[2]);
    if (a) return `${a}-${String(Number(m[1])).padStart(2, "0")}`;
  }
  return null;
}

/** Nombre del mes con mayúscula inicial («2024-04» → «Abril 2024»). */
export function mesLegible(mes: string): string {
  const [a, m] = mes.split("-");
  const n = NOMBRES_MES[Number(m) - 1] ?? "";
  return `${n.charAt(0).toUpperCase()}${n.slice(1)} ${a}`;
}

/**
 * Lee la fecha que lleva escrita la rejilla abajo a la izquierda (con la hoja ya derecha): se recorta esa zona, se agranda y se lee; si ahí no está,
 * se prueba con toda la mitad de abajo.
 */
export async function leerMesDeRejilla(imagen: Buffer, giro: number): Promise<string | null> {
  try {
    const derecha = await sharp(imagen, { failOn: "none" }).rotate(giro).png().toBuffer();
    const { width = 0, height = 0 } = await sharp(derecha).metadata();
    if (width < 200 || height < 200) return null;
    const zonas = [
      { left: 0, top: Math.floor(height * 0.55), width: Math.floor(width * 0.5), height: height - Math.floor(height * 0.55) },
      { left: 0, top: Math.floor(height * 0.5), width, height: height - Math.floor(height * 0.5) },
    ];
    for (const z of zonas) {
      const recorte = await sharp(derecha).extract(z).resize({ width: Math.min(3000, z.width * 2), withoutEnlargement: false }).png().toBuffer();
      for (const psm of ["disperso", "automatico"] as const) {
        const lineas = await ocrImagenes([recorte], { psm, motorElegido: true });
        const mes = mesDeTexto(lineas.map((l) => l.texto).join("\n"));
        if (mes) return mes;
      }
    }
  } catch (e) {
    console.warn("No se ha podido leer la fecha de la rejilla:", e instanceof Error ? e.message : e);
  }
  return null;
}

export const CARACTERES = "0123456789BCDFGHJKLMNPRSTVWXYZ";
const MATRICULA = /^(\d{4})([BCDFGHJKLMNPRSTVWXYZ]{3})$/;
const UMBRAL_OSCURO = 125;
/** Lado largo de un A4 a 300 ppp. */
const LADO_MAXIMO = 3508;
/** 300 ppp: con menos resolución las cifras 5, 6 y 8 se confunden entre sí. */
const ESCALA_LECTURA = 300 / 72;

interface Gris {
  datos: Buffer;
  ancho: number;
  alto: number;
  /** Gris por debajo del cual un píxel cuenta como tinta de la tabla (por defecto `UMBRAL_OSCURO`). */
  umbral?: number;
}

export async function aGris(img: Buffer, giro: number): Promise<Gris> {
  const { data, info } = await sharp(img, { failOn: "none" }).rotate(giro).grayscale().raw().toBuffer({ resolveWithObject: true });
  return { datos: data, ancho: info.width, alto: info.height };
}

/** Tramos horizontales oscuros (líneas de la tabla) de al menos `minimo` píxeles, fila a fila. */
export function tramosHorizontales(g: Gris, minimo: number): { y: number; x: number; largo: number }[] {
  const salida: { y: number; x: number; largo: number }[] = [];
  for (let y = 0; y < g.alto; y++) {
    let ini = -1;
    let ultimo = -1;
    const cerrar = () => {
      if (ini >= 0 && ultimo - ini + 1 >= minimo) salida.push({ y, x: ini, largo: ultimo - ini + 1 });
      ini = -1;
    };
    for (let x = 0; x < g.ancho; x++) {
      if (g.datos[y * g.ancho + x] < (g.umbral ?? UMBRAL_OSCURO)) {
        if (ini < 0) ini = x;
        ultimo = x;
      } else if (ini >= 0 && x - ultimo > 2) {
        // el escáner deja alguna rotura en la línea: se tolera un hueco de hasta 2 píxeles
        cerrar();
      }
    }
    cerrar();
  }
  return salida;
}

/** Agrupa filas consecutivas en líneas (centro y x de inicio). */
export function lineasHorizontales(tramos: { y: number; x: number; largo: number }[]): { y: number; x: number; largo: number }[] {
  const lineas: { y: number; x: number; largo: number }[] = [];
  let i = 0;
  while (i < tramos.length) {
    const ini = tramos[i];
    let fin = ini;
    let j = i + 1;
    while (j < tramos.length && tramos[j].y - fin.y <= 1) {
      fin = tramos[j];
      j++;
    }
    lineas.push({ y: Math.round((ini.y + fin.y) / 2), x: ini.x, largo: ini.largo });
    i = j;
  }
  return lineas;
}

const mediana = (n: number[]) => {
  const o = [...n].sort((a, b) => a - b);
  return o.length === 0 ? 0 : o[Math.floor(o.length / 2)];
};

/** Posiciones x de las líneas verticales (columnas oscuras) dentro de una banda de la imagen. */
export function lineasVerticales(g: Gris, y0: number, y1: number, x0: number, x1: number): number[] {
  const alto = y1 - y0;
  const xs: number[] = [];
  let enLinea = false;
  let ini = 0;
  for (let x = Math.max(0, x0); x < Math.min(g.ancho, x1); x++) {
    let oscuros = 0;
    for (let y = y0; y < y1; y++) if (g.datos[y * g.ancho + x] < (g.umbral ?? UMBRAL_OSCURO)) oscuros++;
    const esLinea = oscuros > alto * 0.5;
    if (esLinea && !enLinea) ini = x;
    if (!esLinea && enLinea) xs.push(Math.round((ini + x - 1) / 2));
    enLinea = esLinea;
  }
  return xs;
}

interface Celda {
  x: number;
  y: number;
  ancho: number;
  alto: number;
}

type Linea = { y: number; x: number; largo: number };

/** Las filas de una tabla van a intervalos regulares: devuelve el tramo más largo de líneas con ese ritmo. */
function tablaRegular(lineas: Linea[]): { tabla: Linea[]; paso: number } | null {
  if (lineas.length < 4) return null;
  const paso = mediana(lineas.slice(1).map((l, i) => l.y - lineas[i].y).filter((s) => s > 5));
  if (paso <= 5) return null;
  let tabla: Linea[] = [];
  let actual: Linea[] = [];
  for (const l of lineas) {
    const ultima = actual[actual.length - 1];
    if (ultima && (l.y - ultima.y < paso * 0.7 || l.y - ultima.y > paso * 1.4)) {
      if (actual.length > tabla.length) tabla = actual;
      actual = [];
    }
    actual.push(l);
  }
  if (actual.length > tabla.length) tabla = actual;
  return tabla.length < 4 ? null : { tabla, paso };
}

/** Celdas de la columna de matrículas: una por fila de la tabla. */
export function celdasMatricula(g: Gris): Celda[] {
  return cuadricula(g).celdas;
}

/** ¿Hay línea horizontal de la tabla entre dos x, a la altura `y`? (se mira una franja de unos píxeles por si la línea baila) */
function hayLineaEntre(g: Gris, y: number, x0: number, x1: number): boolean {
  if (x1 - x0 < 8) return false;
  let mejor = 0;
  for (let dy = -3; dy <= 3; dy++) {
    const yy = y + dy;
    if (yy < 0 || yy >= g.alto) continue;
    let oscuros = 0;
    for (let x = x0 + 3; x < x1 - 3; x++) if (g.datos[yy * g.ancho + x] < (g.umbral ?? UMBRAL_OSCURO) + 40) oscuros++;
    mejor = Math.max(mejor, oscuros / (x1 - x0 - 6));
  }
  return mejor > 0.6;
}

/**
 * La cuadrícula de la hoja: las celdas de la columna de matrículas y, si se encuentra, la columna «IMPORTE», que es la caja suelta que hay a la
 * derecha de la tabla (separada de ella por un hueco en blanco) con las mismas filas.
 */
export function cuadricula(g: Gris): { celdas: Celda[]; importe: { x: number; ancho: number } | null } {
  // Un JPEG comprimido o un escaneo claro dejan las líneas de la tabla más grises y el umbral normal pierde filas o la caja de importes: se
  // prueban umbrales más permisivos y se queda el que da más filas (y, a igualdad, el que encuentra la columna de importes)
  let mejor = cuadriculaCon(g);
  const nota = (r: { celdas: Celda[]; importe: unknown }) => r.celdas.length + (r.importe ? 100 : 0);
  for (const umbral of [150, 170, 190]) {
    if (mejor.celdas.length >= 20 && mejor.importe) break;
    const r = cuadriculaCon({ ...g, umbral });
    if (nota(r) > nota(mejor)) mejor = r;
  }
  return mejor;
}

function cuadriculaCon(g: Gris): { celdas: Celda[]; importe: { x: number; ancho: number } | null } {
  const nada = { celdas: [] as Celda[], importe: null };
  const tolerancia = Math.round(g.ancho * 0.012);
  const tramos = tramosHorizontales(g, Math.round(g.ancho * 0.1));
  // La tabla de matrículas es la de la mitad izquierda con más filas regulares (la hoja trae otras tablas).
  let mejor: { x0: number; tabla: Linea[]; paso: number } | null = null;
  for (const t of tramos.filter((o) => o.x < g.ancho * 0.4)) {
    const candidata = tablaRegular(lineasHorizontales(tramos.filter((o) => Math.abs(o.x - t.x) <= tolerancia)));
    if (candidata && candidata.tabla.length >= 5 && (!mejor || candidata.tabla.length > mejor.tabla.length)) mejor = { x0: t.x, ...candidata };
  }
  if (!mejor) return nada;
  const { x0, tabla, paso } = mejor;
  const yIni = tabla[0].y;
  const yFin = tabla[tabla.length - 1].y;
  const verticales = lineasVerticales(g, yIni + 3, Math.min(yFin, yIni + paso * 8) - 3, x0 - tolerancia * 2, x0 + Math.round(g.ancho * 0.3));
  const izquierda = verticales.find((x) => Math.abs(x - x0) <= tolerancia * 3);
  if (izquierda === undefined) return nada;
  const derecha = verticales.find((x) => x > izquierda + g.ancho * 0.05);
  if (derecha === undefined) return nada;
  const celdas: Celda[] = [];
  for (let i = 0; i + 1 < tabla.length; i++) {
    const alto = tabla[i + 1].y - tabla[i].y;
    if (alto < paso * 0.7 || alto > paso * 1.4) continue;
    celdas.push({ x: izquierda + 4, y: tabla[i].y + 3, ancho: derecha - izquierda - 8, alto: alto - 6 });
  }
  // Columna de importes: tras el borde derecho de la tabla (hasta donde llegan sus líneas de fila) hay un hueco y después otra caja
  let importe: { x: number; ancho: number } | null = null;
  const yLinea = tabla[Math.min(2, tabla.length - 1)].y;
  const todas = lineasVerticales(g, yIni + 3, Math.min(yFin, yIni + paso * 8) - 3, izquierda - 2, Math.round(g.ancho * 0.7)).filter((x) => x >= izquierda);
  let k = 0;
  while (k + 1 < todas.length && hayLineaEntre(g, yLinea, todas[k], todas[k + 1])) k++;
  // todas[k] es el borde derecho de la tabla; la caja de importes es el siguiente par de verticales unido por las líneas de fila
  for (let n = k + 1; n + 1 < todas.length; n++) {
    if (hayLineaEntre(g, yLinea, todas[n], todas[n + 1]) && todas[n + 1] - todas[n] > g.ancho * 0.03) {
      importe = { x: todas[n] + 4, ancho: todas[n + 1] - todas[n] - 8 };
      break;
    }
  }
  return { celdas, importe };
}

/** Recorte binarizado de la celda (tinta negra sobre blanco), sin los bordes de la tabla. */
async function celdaBinaria(img: Buffer, c: Celda, umbral = 140): Promise<{ datos: Buffer; ancho: number; alto: number }> {
  const { data, info } = await sharp(img, { failOn: "none" })
    .extract({ left: c.x, top: c.y, width: c.ancho, height: c.alto })
    .grayscale()
    .normalise()
    .threshold(umbral)
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { datos: data, ancho: info.width, alto: info.height };
}

/** Separa los caracteres de la celda por las columnas en blanco que hay entre ellos. */
function segmentos(b: { datos: Buffer; ancho: number; alto: number }): { x0: number; x1: number }[] {
  const hay = (x: number) => {
    for (let y = 0; y < b.alto; y++) if (b.datos[y * b.ancho + x] === 0) return true;
    return false;
  };
  const salida: { x0: number; x1: number }[] = [];
  let ini = -1;
  for (let x = 0; x <= b.ancho; x++) {
    const tinta = x < b.ancho && hay(x);
    if (tinta && ini < 0) ini = x;
    if (!tinta && ini >= 0) {
      if (x - ini >= 3) salida.push({ x0: ini, x1: x - 1 });
      ini = -1;
    }
  }
  return salida;
}

/** Recorta un carácter suelto, con margen blanco y un tamaño cómodo para el OCR. */
async function recorteCaracter(b: { datos: Buffer; ancho: number; alto: number }, s: { x0: number; x1: number }, altura = 70): Promise<Buffer> {
  return sharp(b.datos, { raw: { width: b.ancho, height: b.alto, channels: 1 } })
    .extract({ left: s.x0, top: 0, width: s.x1 - s.x0 + 1, height: b.alto })
    .resize({ height: altura, fit: "contain", background: "#ffffff" })
    .extend({ top: 16, bottom: 16, left: 16, right: 16, background: "#ffffff" })
    .png()
    .toBuffer();
}

/**
 * ¿Hay algo escrito en la celda? Las celdas vacías solo traen ruido del escáner, y la franja que queda entre la cabecera y la primera
 * fila solo trae el borde de la tabla: por eso solo cuenta la tinta del centro de la celda, no la de los bordes.
 */
export function celdaConTinta(g: Gris, c: Celda): boolean {
  const y0 = c.y + Math.round(c.alto * 0.25);
  const y1 = c.y + Math.round(c.alto * 0.75);
  const x0 = c.x + Math.round(c.ancho * 0.1);
  const x1 = c.x + Math.round(c.ancho * 0.9);
  let oscuros = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (g.datos[y * g.ancho + x] < 110) oscuros++;
  return oscuros > (x1 - x0) * (y1 - y0) * 0.02;
}

/** Matrícula que contiene el texto que leyó un motor de OCR (con las confusiones típicas corregidas), o null. */
export function matriculaDeTexto(texto: string): string | null {
  const limpio = texto.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const directa = limpio.match(/\d{4}[BCDFGHJKLMNPRSTVWXYZ]{3}/);
  if (directa) return directa[0];
  for (let i = 0; i + 7 <= limpio.length; i++) {
    const r = repararMatricula(limpio.slice(i, i + 7));
    if (r) return r;
  }
  return null;
}

const A_CIFRA: Record<string, string> = { S: "5", O: "0", I: "1", B: "8", Z: "2", G: "6", T: "7", L: "1", D: "0" };
const A_LETRA: Record<string, string> = { "5": "S", "0": "D", "8": "B", "1": "L", "2": "Z", "6": "G", "7": "T" };

/** Corrige confusiones típicas del OCR según la posición: cifras en las cuatro primeras, consonantes en las tres últimas. */
function repararMatricula(texto: string): string | null {
  if (texto.length !== 7) return null;
  const r = [...texto].map((c, i) => (i < 4 ? A_CIFRA[c] ?? c : A_LETRA[c] ?? c)).join("");
  return MATRICULA.test(r) ? r : null;
}

/** La celda sin sus bordes: con escaneos grandes o comprimidos las líneas de la tabla salen gruesas y, si entran en el recorte, el OCR solo ve una raya. */
function dentroDe(c: Celda): Celda {
  const mx = Math.round(c.ancho * 0.07);
  const my = Math.round(c.alto * 0.14);
  return { x: c.x + mx, y: c.y + my, ancho: c.ancho - 2 * mx, alto: c.alto - 2 * my };
}

/** Importe en céntimos de lo leído en una celda («60,00», «1.576,57»); null si no tiene forma de importe con dos decimales. */
export function importeDeTexto(texto: string): number | null {
  const t = texto.replace(/\s/g, "");
  const m = /^(\d{1,3}(?:\.\d{3})*|\d+)[,.](\d{2})$/.exec(t);
  if (!m) return null;
  const euros = Number(m[1].replace(/\./g, ""));
  return Number.isFinite(euros) && euros < 100_000 ? euros * 100 + Number(m[2]) : null;
}

/** Recorte de la celda en grises, listo para leer la línea entera. */
async function recorteLinea(img: Buffer, c: Celda, altura = 90): Promise<Buffer> {
  return sharp(img, { failOn: "none" })
    .extract({ left: c.x, top: c.y, width: c.ancho, height: c.alto })
    .resize({ height: altura })
    .grayscale()
    .normalise()
    .extend({ top: 12, bottom: 12, left: 12, right: 12, background: "#ffffff" })
    .png()
    .toBuffer();
}

/** Carácter más repetido (en empate, el primero que apareció). */
function mayoria(chars: string[]): string {
  const cuenta = new Map<string, number>();
  for (const c of chars) cuenta.set(c, (cuenta.get(c) ?? 0) + 1);
  return [...cuenta].sort((x, y) => y[1] - x[1])[0][0];
}

/**
 * Nota de lo leído con un giro de la hoja, para quedarse con el mejor: manda el número de matrículas válidas (y su confianza), y las lecturas
 * sin forma de matrícula restan, porque una hoja mal girada da sobre todo lecturas sin sentido.
 */
export function notaDeLectura(matriculas: MatriculaLeida[]): number {
  const validas = matriculas.filter((m) => m.valida);
  return validas.length * 100 + validas.reduce((n, m) => n + m.confianza, 0) / 100 - (matriculas.length - validas.length) * 30;
}

/** Lee las matrículas de una imagen de la rejilla (PNG/JPG). Prueba los giros habituales de un escáner. */
export async function leerMatriculasDeImagen(original: Buffer): Promise<LecturaHoja> {
  await cargarAjustesOcr();
  // Un escaneo a 600 ppp (7.000 píxeles) trae las líneas de la tabla tan gruesas y con tantas roturas que la cuadrícula no se encuentra:
  // se trabaja siempre al tamaño de un A4 a 300 ppp, que es para el que están ajustadas las medidas
  const meta = await sharp(original, { failOn: "none" }).metadata();
  const imagen =
    Math.max(meta.width ?? 0, meta.height ?? 0) > LADO_MAXIMO
      ? await sharp(original, { failOn: "none" }).resize({ width: LADO_MAXIMO, height: LADO_MAXIMO, fit: "inside" }).png().toBuffer()
      : original;
  // Motor de OCR elegido (RapidOCR, Apple Vision…): lee cada celda y su lectura cuenta como un voto más, el primero; con Tesseract
  // solo se usan las lecturas propias de la rejilla
  const motores = cadenaDeMotores(ajustesOcr().motor);
  // Se prueban los giros de un escáner y se queda la lectura con más matrículas válidas: una hoja del revés también tiene cuadrículas
  // y, si se aceptara el primer giro que «lee algo», saldrían matrículas inventadas.
  let mejor: { matriculas: MatriculaLeida[]; giro: number; nota: number } | null = null;
  for (const giro of [270, 90, 0, 180]) {
    const girada = await sharp(imagen, { failOn: "none" }).rotate(giro).png().toBuffer();
    const g = await aGris(girada, 0);
    const rejilla = cuadricula(g);
    const celdas = rejilla.celdas.filter((c) => celdaConTinta(g, c));
    if (celdas.length === 0) continue;
    // Lectura 1: la celda entera como una línea. Lectura 2: carácter a carácter (cifras en las cuatro primeras
    // posiciones y consonantes en las tres últimas), que evita confusiones como 5/S o 0/O.
    const lineas = await ocrCeldas(await Promise.all(celdas.map((c) => recorteLinea(girada, c))), CARACTERES);
    // Lecturas carácter a carácter con distinto umbral y tamaño: si una letra se confunde (P/D, 1/4…) las otras la corrigen por voto
    const VARIANTES: { umbral: number; altura: number }[] = [
      { umbral: 140, altura: 70 },
      { umbral: 175, altura: 96 },
      { umbral: 110, altura: 96 },
      { umbral: 125, altura: 130 },
      { umbral: 160, altura: 130 },
      { umbral: 190, altura: 70 },
    ];
    const porCaracter: string[][] = [];
    for (const c of celdas) {
      const lecturas: string[] = [];
      for (const v of VARIANTES) {
        const bin = await celdaBinaria(girada, c, v.umbral);
        const trozos = segmentos(bin);
        if (trozos.length !== 7) continue;
        const imgs = await Promise.all(trozos.map((t) => recorteCaracter(bin, t, v.altura)));
        const cifras = await ocrCeldas(imgs.slice(0, 4), "0123456789", "caracter");
        const letras = await ocrCeldas(imgs.slice(4), "BCDFGHJKLMNPRSTVWXYZ", "caracter");
        lecturas.push([...cifras, ...letras].map((l) => l.texto.replace(/\s/g, "")).join(""));
      }
      porCaracter.push(lecturas);
    }
    const delMotor: (string | null)[] = [];
    if (motores.length > 0) {
      for (const c of celdas) {
        try {
          const lineas = await ocrImagenes([await recorteLinea(girada, c)], { motorElegido: true, psm: "disperso" });
          delMotor.push(matriculaDeTexto(lineas.map((l) => l.texto).join("")));
        } catch {
          delMotor.push(null);
        }
      }
    }
    // Importe de cada fila (si la hoja trae la caja «IMPORTE»): la celda de la misma fila, leída solo con cifras
    const importes: (number | null)[] = celdas.map(() => null);
    if (rejilla.importe) {
      const col = rejilla.importe;
      try {
        // Cada celda se lee a varios tamaños (los números pequeños y azules se leen mejor ampliados, cada escáner pide uno) y se queda la primera lectura con forma de importe
        for (const altura of [90, 140, 200, 60]) {
          if (importes.every((x) => x !== null)) break;
          const pendientes = celdas.map((_, k) => k).filter((k) => importes[k] === null);
          const leidos = await ocrCeldas(await Promise.all(pendientes.map((k) => recorteLinea(girada, dentroDe({ x: col.x, y: celdas[k].y, ancho: col.ancho, alto: celdas[k].alto }), altura))), "0123456789,.");
          leidos.forEach((l, n) => {
            importes[pendientes[n]] = importeDeTexto(l.texto);
          });
        }
      } catch {
        /* sin importes: se escriben a mano */
      }
    }
    const matriculas: MatriculaLeida[] = [];
    const vistas = new Set<string>();
    for (let i = 0; i < celdas.length; i++) {
      const a = lineas[i].texto.replace(/\s/g, "").toUpperCase();
      const motor = delMotor[i] ?? null;
      const validas = [...(motor ? [motor] : []), ...(MATRICULA.test(a) ? [a] : []), ...porCaracter[i].filter((x) => MATRICULA.test(x))];
      const b = porCaracter[i][0] ?? "";
      // Voto por posición entre todas las lecturas válidas (la línea entera cuenta como una más)
      // (la lectura del motor elegido cuenta doble: gana los empates)
      const votos = motor ? [motor, ...validas] : validas;
      const votada = validas.length > 0 ? [...validas[0]].map((_, k) => mayoria(votos.map((x) => x[k]))).join("") : "";
      const unanimes = validas.length >= 2 && validas.every((x) => x === validas[0]);
      const reparada = validas.length > 0 ? null : repararMatricula(a) ?? repararMatricula(b);
      const elegida = validas.length > 0 ? (MATRICULA.test(votada) ? votada : validas[0]) : reparada ?? (a || b);
      const valida = MATRICULA.test(elegida);
      const acuerdo = validas.filter((x) => x === elegida).length;
      const confianza = !valida ? 0 : reparada ? 40 : unanimes && validas.length >= 3 ? 98 : unanimes ? 95 : acuerdo >= 2 && acuerdo * 2 > validas.length ? 85 : validas.length === 1 ? 70 : 55;
      if (valida && vistas.has(elegida)) continue;
      if (valida) vistas.add(elegida);
      if (elegida.length >= 5) matriculas.push({ matricula: elegida, confianza, valida, importe: importes[i] });
    }
    if (matriculas.length === 0) continue;
    const validas = matriculas.filter((m) => m.valida);
    const nota = notaDeLectura(matriculas);
    if (!mejor || nota > mejor.nota) mejor = { matriculas, giro, nota };
    // Todas válidas y fiables: es la hoja derecha, no hace falta probar más giros
    if (validas.length === matriculas.length && validas.every((m) => m.confianza >= 85)) break;
  }
  if (mejor) return { matriculas: mejor.matriculas, giro: mejor.giro, mes: await leerMesDeRejilla(imagen, mejor.giro) };
  return { matriculas: [], giro: 0, mes: null };
}

/** Mes (AAAA-MM) de una rejilla escaneada leyendo solo su fecha, sin leer las matrículas: prueba los giros de un escáner hasta dar con la fecha. */
export async function leerMesDeFichero(datos: Buffer): Promise<string | null> {
  const tipo = tipoDeFichero(datos);
  if (!tipo) return null;
  return enCola(async () => {
    await cargarAjustesOcr();
    const imagenes = tipo === "pdf" ? (await imagenesDePdf(datos, ESCALA_LECTURA)).imagenes : [datos];
    for (const img of imagenes) {
      for (const giro of [270, 90, 0, 180]) {
        const mes = await leerMesDeRejilla(img, giro);
        if (mes) return mes;
      }
    }
    return null;
  });
}

/** Lee las matrículas de un PDF escaneado o de una imagen. Devuelve una lectura por página. */
export async function leerMatriculasDeFichero(datos: Buffer): Promise<LecturaHoja[]> {
  const tipo = tipoDeFichero(datos);
  if (!tipo) throw new HttpError(415, "Formato no admitido: sube un PDF o una imagen (PNG, JPG, WebP).");
  // Por la misma fila de espera que el resto de lecturas escaneadas: de una en una, para no competir por la CPU con otras
  return enCola(async () => {
    const imagenes = tipo === "pdf" ? (await imagenesDePdf(datos, ESCALA_LECTURA)).imagenes : [datos];
    const lecturas: LecturaHoja[] = [];
    for (const img of imagenes) lecturas.push(await leerMatriculasDeImagen(img));
    return lecturas;
  });
}
