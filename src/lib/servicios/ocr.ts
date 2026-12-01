import path from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { HttpError } from "@/lib/auth/sesion";
import { cabeceraDeOtroDocumento } from "@/lib/documentos/pedido";
import { completarConBanda, faltasDeLaCabecera, hayFaltas } from "@/lib/documentos/cabecera-pedido";
import { filasDeTexto, type FilaRejilla } from "@/lib/rejilla/analizar";
import { ajustesOcr, cargarAjustesOcr } from "./ocr-ajustes";
import { ocrImagenesVision } from "./ocr-vision";
import { ocrImagenesRapido } from "./ocr-rapido";

/**
 * Reconocimiento (OCR) local de la rejilla en PDF o imagen. Todo se ejecuta en el propio equipo (Tesseract compilado a
 * WebAssembly, con el idioma español incluido): no se envía nada a internet y funciona igual en AMD64 y ARM64.
 *
 * - PDF con texto (lo habitual si se exporta desde Excel o un programa): se lee el texto directamente, sin OCR.
 * - PDF escaneado o foto: se rasteriza/lee la imagen y se reconoce con Tesseract.
 */

export const MAX_BYTES_OCR = 500 * 1024 * 1024;
const MAX_PAGINAS = 15;
/** Un pedido lleva los datos en las primeras hojas; leer más por OCR solo alarga la espera (en la Raspberry, minutos). */
const MAX_PAGINAS_PEDIDO = 2;
/** Tiempo máximo de una lectura de pedido: pasado este tiempo se libera la cola para que las demás sigan. */
const MAX_MS_PEDIDO = 270_000;
const ESCALA_RASTER = 2.5;

export interface ResultadoOcr {
  filas: FilaRejilla[];
  texto: string;
  metodo: "texto-pdf" | "ocr";
  paginas: number;
  aviso: string | null;
}

export type TipoOcr = "pdf" | "imagen";

/** Detecta el tipo por la firma del fichero (no se fía del nombre ni de la cabecera). */
export function tipoDeFichero(datos: Buffer): TipoOcr | null {
  if (datos.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  const h = datos.subarray(0, 12);
  if (h[0] === 0x89 && h.subarray(1, 4).toString("latin1") === "PNG") return "imagen";
  if (h[0] === 0xff && h[1] === 0xd8) return "imagen";
  if (h.subarray(0, 4).toString("latin1") === "RIFF" && h.subarray(8, 12).toString("latin1") === "WEBP") return "imagen";
  if (h.subarray(0, 2).toString("latin1") === "BM") return "imagen";
  if ((h[0] === 0x49 && h[1] === 0x49 && h[2] === 0x2a) || (h[0] === 0x4d && h[1] === 0x4d && h[3] === 0x2a)) return "imagen";
  return null;
}

/** Solo un reconocimiento a la vez: el OCR consume mucha memoria y CPU, sobre todo en la Raspberry Pi. */
let cola: Promise<unknown> = Promise.resolve();
export function enCola<T>(tarea: () => Promise<T>, maxMs?: number): Promise<T> {
  const conLimite = (): Promise<T> => {
    if (!maxMs) return tarea();
    let temporizador: NodeJS.Timeout | undefined;
    const limite = new Promise<never>((_, rechazar) => {
      temporizador = setTimeout(() => rechazar(new HttpError(504, "La lectura ha tardado demasiado y se ha cancelado. Prueba con otra copia del documento o rellena los datos a mano.")), maxMs);
    });
    return Promise.race([tarea(), limite]).finally(() => clearTimeout(temporizador));
  };
  const siguiente = cola.then(conLimite, conLimite);
  cola = siguiente.catch(() => undefined);
  return siguiente;
}

export function carpetaIdioma(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "node_modules", "@tesseract.js-data", "spa", "4.0.0_best_int");
}

export interface LineaOcr {
  texto: string;
  confianza: number;
}

/** Une las palabras de una línea; un hueco grande entre dos palabras (otra columna de la hoja) se marca con dos espacios. */
function unirPalabrasConColumnas(palabras: { text: string; confidence: number; bbox: { x0: number; x1: number; y0: number; y1: number } }[], confianzaMinima?: number): string {
  const validas = palabras.filter((w) => confianzaMinima === undefined || w.confidence >= confianzaMinima);
  const alto = Math.max(1, ...validas.map((w) => w.bbox.y1 - w.bbox.y0));
  return validas.map((w, i) => (i === 0 ? w.text : `${w.bbox.x0 - validas[i - 1].bbox.x1 > alto * 1.5 ? "  " : " "}${w.text}`)).join("");
}

const avisadoFallo = new Set<string>();

function avisarFalloUnaVez(motor: string, e: unknown): void {
  if (avisadoFallo.has(motor)) return;
  avisadoFallo.add(motor);
  console.error(`${motor} no está disponible, se usa el siguiente motor:`, e instanceof Error ? e.message : e);
}

type OpcionesOcr = { lista?: string; psm?: "bloque" | "disperso" | "automatico"; confianzaMinima?: number; columnas?: boolean; motorElegido?: boolean };

/**
 * Motores a probar, en orden, para el motor elegido en Configuración: Apple Vision (solo macOS) → RapidOCR → Tesseract. Cada uno
 * es el respaldo del anterior: si falla (no está instalado, no hay GPU, error al compilar…) se pasa al siguiente.
 */
export function cadenaDeMotores(motor: ReturnType<typeof ajustesOcr>["motor"]): ("vision" | "rapido-cpu" | "rapido-gpu")[] {
  if (motor === "vision") return ["vision", "rapido-cpu"];
  if (motor === "rapido-gpu") return ["rapido-gpu"];
  if (motor === "rapido-cpu") return ["rapido-cpu"];
  return [];
}

export async function ocrImagenes(imagenes: Buffer[], opciones: OpcionesOcr = {}): Promise<LineaOcr[]> {
  // Motor elegido en Configuración, solo para leer pedidos (la rejilla de comisiones está afinada para Tesseract). Con lista de
  // caracteres permitidos (lecturas muy concretas) también se usa Tesseract.
  if (opciones.motorElegido && !opciones.lista) {
    for (const motor of cadenaDeMotores(ajustesOcr().motor)) {
      try {
        if (motor === "vision") return await ocrImagenesVision(imagenes, { columnas: opciones.columnas, confianzaMinima: opciones.confianzaMinima });
        return await ocrImagenesRapido(imagenes, { proveedor: motor === "rapido-gpu" ? "gpu" : "cpu", columnas: opciones.columnas, confianzaMinima: opciones.confianzaMinima });
      } catch (e) {
        avisarFalloUnaVez(motor === "vision" ? "Apple Vision" : "RapidOCR", e);
      }
    }
  }
  const { createWorker, PSM } = await import("tesseract.js");
  const worker = await createWorker("spa", 1, { langPath: carpetaIdioma(), gzip: true, cacheMethod: "none" });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: opciones.psm === "disperso" ? PSM.SPARSE_TEXT : opciones.psm === "automatico" ? PSM.AUTO : PSM.SINGLE_BLOCK, preserve_interword_spaces: "1", ...(opciones.lista ? { tessedit_char_whitelist: opciones.lista } : {}) });
    const lineas: LineaOcr[] = [];
    for (const img of imagenes) {
      const { data } = await worker.recognize(img, {}, { blocks: true });
      for (const bloque of data.blocks ?? []) {
        for (const parrafo of bloque.paragraphs) {
          for (const l of parrafo.lines) {
            // Con confianza mínima solo cuentan las palabras bien reconocidas: lo escrito a mano sale con poca confianza
            const texto = opciones.columnas && l.words?.length ? unirPalabrasConColumnas(l.words, opciones.confianzaMinima) : opciones.confianzaMinima !== undefined && l.words?.length ? l.words.filter((w) => w.confidence >= (opciones.confianzaMinima as number)).map((w) => w.text).join(" ") : l.text;
            const t = (opciones.columnas ? texto.replace(/ {3,}/g, "  ").replace(/[^\S ]+/g, " ") : texto.replace(/\s+/g, " ")).trim();
            if (t) lineas.push({ texto: t, confianza: Math.round(l.confidence) });
          }
        }
      }
    }
    return lineas;
  } finally {
    await worker.terminate();
  }
}

/** Confianza mínima de una palabra para tomarla como texto impreso (el manuscrito suele quedar por debajo). */
const CONFIANZA_IMPRESO = 62;

/**
 * Borra de la imagen la tinta de bolígrafo azul o roja oscura (apuntes a mano sobre la hoja impresa): son píxeles de
 * color intenso y oscuro, que no aparecen en el texto impreso (negro) ni en los rellenos de las celdas (colores claros).
 */
export async function quitarTintaBoli(img: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(img, { failOn: "none" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const n = info.width * info.height;
  for (let i = 0; i < n; i++) {
    const r = data[i * 3];
    const g = data[i * 3 + 1];
    const b = data[i * 3 + 2];
    const azul = b > 70 && b - r > 40 && b - g > 15 && r < 110;
    const rojo = r > 110 && r - b > 70 && r - g > 70 && g < 110;
    if (azul || rojo) {
      data[i * 3] = 255;
      data[i * 3 + 1] = 255;
      data[i * 3 + 2] = 255;
    }
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();
}

/** Texto fiable reconocido: caracteres de las líneas con confianza suficiente (sirve para comparar giros). */
const calidad = (lineas: LineaOcr[]): number => lineas.filter((l) => l.confianza >= 60).reduce((s, l) => s + l.texto.replace(/\s/g, "").length, 0);

/**
 * OCR de páginas que pueden venir giradas (un escáner o el móvil las dejan de lado o del revés): si el texto leído es
 * pobre, se prueban los otros tres giros y se queda el que más texto fiable da.
 */
export async function ocrOrientado(imagenes: Buffer[], opciones: { ignorarManuscrito?: boolean; columnas?: boolean; motorElegido?: boolean } = {}): Promise<LineaOcr[]> {
  const todas: LineaOcr[] = [];
  const ocr = { ...(opciones.ignorarManuscrito ? { confianzaMinima: CONFIANZA_IMPRESO } : {}), ...(opciones.columnas ? { columnas: true } : {}), ...(opciones.motorElegido ? { motorElegido: true } : {}) };
  for (const bruta of imagenes) {
    const img = opciones.ignorarManuscrito ? await quitarTintaBoli(bruta) : bruta;
    let mejor = await ocrImagenes([img], ocr);
    let puntos = calidad(mejor);
    for (const giro of puntos >= 60 ? [] : [90, 270, 180]) {
      const l = await ocrImagenes([await sharp(img, { failOn: "none" }).rotate(giro).png().toBuffer()], ocr);
      const p = calidad(l);
      if (p > puntos * 1.3 + 10) {
        mejor = l;
        puntos = p;
      }
      if (puntos >= 60) break;
    }
    todas.push(...mejor);
  }
  return todas;
}

interface ItemTexto {
  str: string;
  transform: number[];
}

/** Agrupa los fragmentos de texto de una página PDF en líneas (misma altura) ordenadas de izquierda a derecha. */
function lineasDePagina(items: ItemTexto[]): string[] {
  const filas: { y: number; piezas: { x: number; s: string }[] }[] = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    const x = it.transform[4];
    const y = it.transform[5];
    const fila = filas.find((f) => Math.abs(f.y - y) <= 3);
    if (fila) fila.piezas.push({ x, s: it.str });
    else filas.push({ y, piezas: [{ x, s: it.str }] });
  }
  return filas
    .sort((a, b) => b.y - a.y)
    .map((f) =>
      f.piezas
        .sort((a, b) => a.x - b.x)
        .map((p) => p.s)
        .join("  "),
    );
}

async function abrirPdf(datos: Buffer) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(/*turbopackIgnore: true*/ process.cwd(), "node_modules", "pdfjs-dist", "legacy", "build", "pdf.worker.mjs")).href;
  try {
    return await pdfjs.getDocument({ data: new Uint8Array(datos), useSystemFonts: false, standardFontDataUrl: `${path.join(/*turbopackIgnore: true*/ process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts").replaceAll("\\", "/")}/`, wasmUrl: `${path.join(/*turbopackIgnore: true*/ process.cwd(), "node_modules", "pdfjs-dist", "wasm").replaceAll("\\", "/")}/`, verbosity: 0 }).promise;
  } catch (e) {
    console.error("PDF no legible:", e instanceof Error ? e.message : e);
    throw new HttpError(400, "No se puede abrir el PDF (¿está dañado o protegido con contraseña?).");
  }
}

type DocumentoPdf = Awaited<ReturnType<typeof abrirPdf>>;

/** Dibuja las páginas del PDF como imágenes PNG. */
async function paginasComoImagenes(doc: DocumentoPdf, paginas: number, escala = ESCALA_RASTER): Promise<Buffer[]> {
  const { createCanvas } = await import("@napi-rs/canvas");
  const imagenes: Buffer[] = [];
  for (let n = 1; n <= paginas; n++) {
    const pagina = await doc.getPage(n);
    const vista = pagina.getViewport({ scale: escala });
    const lienzo = createCanvas(Math.ceil(vista.width), Math.ceil(vista.height));
    const ctx = lienzo.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    await pagina.render({ canvas: lienzo as unknown as HTMLCanvasElement, canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport: vista }).promise;
    imagenes.push(lienzo.toBuffer("image/png"));
  }
  return imagenes;
}

async function textoDePaginas(doc: DocumentoPdf, paginas: number): Promise<string> {
  const lineasTexto: string[] = [];
  for (let n = 1; n <= paginas; n++) {
    const pagina = await doc.getPage(n);
    const contenido = await pagina.getTextContent();
    lineasTexto.push(...lineasDePagina(contenido.items as unknown as ItemTexto[]));
  }
  return lineasTexto.join("\n");
}

/** Cuántas páginas tiene un PDF y, si se pide una, esa página dibujada como PNG (para verla dentro de la aplicación en cualquier navegador). */
export async function paginaDePdf(datos: Buffer, pagina: number | null, escala = 1.7): Promise<{ total: number; png: Buffer | null }> {
  const doc = await abrirPdf(datos);
  try {
    if (pagina === null || pagina < 1 || pagina > doc.numPages) return { total: doc.numPages, png: null };
    const { createCanvas } = await import("@napi-rs/canvas");
    const hoja = await doc.getPage(pagina);
    const vista = hoja.getViewport({ scale: escala });
    const lienzo = createCanvas(Math.ceil(vista.width), Math.ceil(vista.height));
    const ctx = lienzo.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    await hoja.render({ canvas: lienzo as unknown as HTMLCanvasElement, canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport: vista }).promise;
    return { total: doc.numPages, png: lienzo.toBuffer("image/png") };
  } finally {
    await doc.cleanup?.();
  }
}

/** Páginas de un PDF como imágenes (para leer un DNI o un pedido escaneado). */
export async function imagenesDePdf(datos: Buffer, escala?: number): Promise<{ imagenes: Buffer[]; texto: string }> {
  const doc = await abrirPdf(datos);
  try {
    const paginas = Math.min(doc.numPages, MAX_PAGINAS);
    const texto = await textoDePaginas(doc, paginas);
    return { imagenes: await paginasComoImagenes(doc, paginas, escala), texto };
  } finally {
    await doc.cleanup?.();
  }
}

async function leerPdf(datos: Buffer, forzarOcr: boolean): Promise<ResultadoOcr> {
  const doc = await abrirPdf(datos);
  try {
    const paginas = Math.min(doc.numPages, MAX_PAGINAS);
    const texto = await textoDePaginas(doc, paginas);
    const filasTexto = filasDeTexto(texto);
    const aviso = doc.numPages > MAX_PAGINAS ? `El PDF tiene ${doc.numPages} páginas: solo se han leído las ${MAX_PAGINAS} primeras.` : null;
    if (!forzarOcr && filasTexto.length > 0) return { filas: filasTexto, texto, metodo: "texto-pdf", paginas, aviso };
    // Sin texto aprovechable: se dibuja cada página y se reconoce con OCR
    const lineas = await ocrOrientado(await paginasComoImagenes(doc, paginas), { ignorarManuscrito: true });
    return { ...resultadoDeLineas(lineas), metodo: "ocr", paginas, aviso };
  } finally {
    await doc.cleanup?.();
  }
}

function resultadoDeLineas(lineas: LineaOcr[]): Pick<ResultadoOcr, "filas" | "texto" | "aviso"> {
  const texto = lineas.map((l) => l.texto).join("\n");
  const confianza = new Map(lineas.map((l) => [l.texto, l.confianza]));
  return { filas: filasDeTexto(texto, confianza), texto, aviso: null };
}

/** Lee la rejilla de un PDF o imagen y devuelve las filas candidatas (el usuario las revisa antes de guardar). */
export function reconocerRejilla(datos: Buffer, opciones: { forzarOcr?: boolean } = {}): Promise<ResultadoOcr> {
  if (datos.length === 0) throw new HttpError(400, "El fichero está vacío.");
  if (datos.length > MAX_BYTES_OCR) throw new HttpError(413, "El fichero es demasiado grande (máximo 500 MB).");
  const tipo = tipoDeFichero(datos);
  if (!tipo) throw new HttpError(415, "Formato no admitido: sube un PDF o una imagen (PNG, JPG, WebP).");
  return enCola(async () => {
    await cargarAjustesOcr();
    try {
      if (tipo === "pdf") return await leerPdf(datos, opciones.forzarOcr ?? false);
      const lineas = await ocrOrientado([datos], { ignorarManuscrito: true });
      return { ...resultadoDeLineas(lineas), metodo: "ocr" as const, paginas: 1 };
    } catch (e) {
      if (e instanceof HttpError) throw e;
      console.error("Error de OCR:", e instanceof Error ? e.message : e);
      throw new HttpError(500, "No se ha podido leer el fichero. Prueba con otra imagen o añade las filas a mano.");
    }
  });
}

/** Texto de un PDF (capa de texto si la hay; si no, OCR) o de una imagen. Sirve para pedidos y otros documentos. */
/**
 * Criba rápida para cargas masivas: lee solo el tercio de arriba de la primera página (donde va «PEDIDO DE VEHÍCULO», el logotipo
 * y el bloque de cliente). Si hay texto legible y no aparece ninguna señal de pedido, el documento se descarta sin leerlo entero.
 * Si no se puede juzgar (poco texto, página girada…) devuelve false y se hace la lectura completa.
 */
async function pareceAjenoAlPedido(primeraPagina: Buffer): Promise<{ ajeno: boolean; cabecera: string }> {
  const meta = await sharp(primeraPagina, { failOn: "none" }).metadata();
  if (!meta.width || !meta.height) return { ajeno: false, cabecera: "" };
  const arriba = await sharp(primeraPagina, { failOn: "none" }).extract({ left: 0, top: 0, width: meta.width, height: Math.max(1, Math.round(meta.height * 0.34)) }).png().toBuffer();
  const texto = (await ocrOrientado([arriba], { columnas: true, motorElegido: true })).map((l) => l.texto).join(" ");
  const limpio = texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const cabecera = limpio.replace(/\s+/g, " ").trim().slice(0, 160);
  // Hoja de prueba, Anexo VO, oferta…: se descarta sin leer más
  if (cabeceraDeOtroDocumento(limpio)) return { ajeno: true, cabecera };
  if ((limpio.match(/[A-Z]/g) ?? []).length < 25) return { ajeno: false, cabecera };
  return { ajeno: !/PEDIDO|RENAULT|DACIA|VEHICULO|ESTABLECIMIENTO|CLIENTE|RENEW|MATRICULA|BASTIDOR/.test(limpio), cabecera };
}

/** Lectura sin esperar turno (los pedidos en lote, que se leen varios a la vez); conserva su tiempo máximo. */
function enParalelo<T>(tarea: () => Promise<T>, maxMs: number): Promise<T> {
  let temporizador: NodeJS.Timeout | undefined;
  const limite = new Promise<never>((_, rechazar) => {
    temporizador = setTimeout(() => rechazar(new HttpError(504, "La lectura ha tardado demasiado y se ha cancelado. Prueba con otra copia del documento o rellena los datos a mano.")), maxMs);
  });
  return Promise.race([tarea(), limite]).finally(() => clearTimeout(temporizador));
}

/**
 * Si a la lectura de un pedido le falta el número, la fecha de «Emitido» o la línea del modelo (el OCR de la hoja entera se salta a veces
 * líneas sueltas, sobre todo con la hoja algo torcida), vuelve a leer solo esa franja de la primera hoja y completa el texto con lo que salga.
 */
async function reforzarCabecera(pagina: Buffer, texto: string): Promise<string> {
  const f = faltasDeLaCabecera(texto);
  if (!hayFaltas(f)) return texto;
  try {
    const meta = await sharp(pagina, { failOn: "none" }).metadata();
    if (!meta.width || !meta.height) return texto;
    const bandas: [number, number][] = [];
    if (f.numero || f.emitido) bandas.push([0.06, 0.08]);
    if (f.modelo) bandas.push([0.2, 0.2]);
    const lineas: string[] = [];
    for (const [desde, alto] of bandas) {
      const banda = await sharp(pagina, { failOn: "none" }).extract({ left: 0, top: Math.round(meta.height * desde), width: meta.width, height: Math.max(1, Math.round(meta.height * alto)) }).png().toBuffer();
      lineas.push(...(await ocrImagenes([banda], { columnas: true, motorElegido: true })).map((l) => l.texto));
    }
    return completarConBanda(texto, lineas);
  } catch {
    return texto;
  }
}

type TextoLeido = { texto: string; metodo: "texto-pdf" | "ocr"; descartado?: boolean; cabecera?: string };

function textoDeDocumentoInterno(datos: Buffer, opciones: { cribar?: boolean; paralelo?: boolean } = {}): Promise<TextoLeido> {
  if (datos.length === 0) throw new HttpError(400, "El fichero está vacío.");
  if (datos.length > MAX_BYTES_OCR) throw new HttpError(413, "El fichero es demasiado grande (máximo 500 MB).");
  const tipo = tipoDeFichero(datos);
  if (!tipo) throw new HttpError(415, "Formato no admitido: sube un PDF o una imagen (PNG, JPG, WebP).");
  const ejecutar = (t: () => Promise<TextoLeido>) => (opciones.paralelo ? enParalelo(t, MAX_MS_PEDIDO) : enCola(t, MAX_MS_PEDIDO));
  return ejecutar(async () => {
    await cargarAjustesOcr();
    try {
      if (tipo === "imagen") {
        if (opciones.cribar) {
          const c = await pareceAjenoAlPedido(datos);
          if (c.ajeno) return { texto: "", metodo: "ocr" as const, descartado: true, cabecera: c.cabecera };
        }
        const leido = (await ocrOrientado([datos], { columnas: true, motorElegido: true })).map((l) => l.texto).join("\n");
        return { texto: await reforzarCabecera(datos, leido), metodo: "ocr" as const };
      }
      const doc = await abrirPdf(datos);
      try {
        // Un pedido lleva sus datos en las dos primeras hojas: no se lee más
        const paginas = Math.min(doc.numPages, MAX_PAGINAS_PEDIDO);
        const texto = await textoDePaginas(doc, paginas);
        if (texto.replace(/\s/g, "").length >= 40) return { texto, metodo: "texto-pdf" as const };
        // Escaneado: primero solo la primera hoja; si no parece de un pedido se descarta sin leer más
        const primera = await paginasComoImagenes(doc, 1);
        if (opciones.cribar) {
          const c = await pareceAjenoAlPedido(primera[0]);
          if (c.ajeno) return { texto: "", metodo: "ocr" as const, descartado: true, cabecera: c.cabecera };
        }
        const imagenes = paginas > 1 ? [...primera, ...(await paginasComoImagenes(doc, paginas)).slice(1)] : primera;
        const leido = (await ocrOrientado(imagenes, { columnas: true, motorElegido: true })).map((l) => l.texto).join("\n");
        return { texto: await reforzarCabecera(imagenes[0], leido), metodo: "ocr" as const };
      } finally {
        await doc.cleanup?.();
      }
    } catch (e) {
      if (e instanceof HttpError) throw e;
      console.error("Error de OCR:", e instanceof Error ? e.message : e);
      throw new HttpError(500, "No se ha podido leer el documento. Prueba con otra imagen.");
    }
  });
}

/** Lee un documento y anota en el registro del servidor cuánto tardó y con qué motor (para saber qué lecturas pesan). */
export async function textoDeDocumento(datos: Buffer, opciones: { cribar?: boolean; paralelo?: boolean } = {}): Promise<TextoLeido> {
  const inicio = performance.now();
  const kb = Math.round(datos.length / 1024);
  try {
    const r = await textoDeDocumentoInterno(datos, opciones);
    const seg = ((performance.now() - inicio) / 1000).toFixed(1);
    console.info(`Lectura de documento: ${seg} s · ${kb} KB · ${r.descartado ? "descartado (no es un pedido)" : r.metodo}${r.metodo === "ocr" ? ` · motor ${ajustesOcr().motor}` : ""}`);
    return r;
  } catch (e) {
    console.error(`Lectura de documento fallida tras ${((performance.now() - inicio) / 1000).toFixed(1)} s (${kb} KB): ${e instanceof Error ? e.message : e}`);
    throw e;
  }
}

/**
 * Primera mirada a un documento para saber qué es sin leerlo entero: el texto de un PDF con texto, o la parte de arriba de la primera
 * hoja (OCR). `ajeno` vale true si, leyendo la cabecera, no aparece ninguna señal de pedido.
 */
export function mirarDocumento(datos: Buffer): Promise<{ texto: string | null; primera: Buffer | null; ajeno: boolean; cabecera: string }> {
  if (datos.length === 0) throw new HttpError(400, "El fichero está vacío.");
  if (datos.length > MAX_BYTES_OCR) throw new HttpError(413, "El fichero es demasiado grande (máximo 500 MB).");
  const tipo = tipoDeFichero(datos);
  if (!tipo) throw new HttpError(415, "Formato no admitido: sube un PDF o una imagen (PNG, JPG, WebP).");
  return enCola(async () => {
    await cargarAjustesOcr();
    try {
      if (tipo === "imagen") return { texto: null, primera: datos, ...(await pareceAjenoAlPedido(datos)) };
      const doc = await abrirPdf(datos);
      try {
        const texto = await textoDePaginas(doc, Math.min(doc.numPages, MAX_PAGINAS_PEDIDO));
        if (texto.replace(/\s/g, "").length >= 40) return { texto, primera: null, ajeno: false, cabecera: texto.replace(/\s+/g, " ").trim().slice(0, 160) };
        const primera = (await paginasComoImagenes(doc, 1))[0];
        return { texto: null, primera, ...(await pareceAjenoAlPedido(primera)) };
      } finally {
        await doc.cleanup?.();
      }
    } catch (e) {
      if (e instanceof HttpError) throw e;
      console.error("Error de OCR:", e instanceof Error ? e.message : e);
      throw new HttpError(500, "No se ha podido leer el documento. Prueba con otra imagen.");
    }
  }, MAX_MS_PEDIDO);
}

/** OCR de recortes de una sola línea (una celda): devuelve un resultado por imagen, en el mismo orden. */
export async function ocrCeldas(imagenes: Buffer[], lista: string, modo: "linea" | "caracter" = "linea"): Promise<LineaOcr[]> {
  const { createWorker, PSM } = await import("tesseract.js");
  const worker = await createWorker("spa", 1, { langPath: carpetaIdioma(), gzip: true, cacheMethod: "none" });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: modo === "caracter" ? PSM.SINGLE_CHAR : PSM.SINGLE_LINE, tessedit_char_whitelist: lista });
    const salida: LineaOcr[] = [];
    for (const img of imagenes) {
      const { data } = await worker.recognize(img);
      salida.push({ texto: data.text.replace(/\s+/g, " ").trim(), confianza: Math.round(data.confidence) });
    }
    return salida;
  } finally {
    await worker.terminate();
  }
}
