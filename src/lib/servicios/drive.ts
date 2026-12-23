import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { open, stat } from "node:fs/promises";
import path from "node:path";
import { eq, inArray, sql } from "drizzle-orm";
import type { Ejecutor } from "@/db";
import { ajustes, conexionDrive, copiasSeguridad } from "@/db/schema";
import { cifrar, descifrar } from "@/lib/auth/cifrado";
import { HttpError } from "@/lib/auth/sesion";
import { dirCopias, leerAjustesCopias, obtenerCopia } from "./copias";

/** Conexión con Google Drive (13.4): OAuth 2.0 de servidor web, alcance mínimo `drive.file`, solo se guarda el refresh token (cifrado). */

const ALCANCE = "https://www.googleapis.com/auth/drive.file";
const URL_AUTORIZACION = "https://accounts.google.com/o/oauth2/v2/auth";
const URL_TOKEN = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/drive/v3";
const API_SUBIDA = "https://www.googleapis.com/upload/drive/v3/files";
export const NOMBRE_CARPETA = "GestorVentasPi-Copias";
/** Tamaño de trozo: múltiplo de 256 KiB, como exige la subida reanudable. */
const trozo = (): number => Number(process.env.DRIVE_TROZO) || 8 * 1024 * 1024;

export interface CredencialesGoogle {
  id: string;
  secreto: string;
  /** De dónde salen: de la aplicación (se escriben en Configuración) o del archivo .env. */
  origen: "aplicacion" | "env";
}

const MIME_CARPETA = "application/vnd.google-apps.folder";
const CLAVE_CLIENT_ID = "drive_client_id";
const CLAVE_CLIENT_SECRETO = "drive_client_secreto";

/** Credenciales OAuth de Google: las guardadas en la aplicación y, si no hay, las del .env (compatibilidad). */
export async function leerCredenciales(ej: Ejecutor): Promise<CredencialesGoogle | null> {
  const filas = await ej.select().from(ajustes);
  const id = filas.find((f) => f.clave === CLAVE_CLIENT_ID)?.valor;
  const cif = filas.find((f) => f.clave === CLAVE_CLIENT_SECRETO)?.valor;
  if (id && cif) {
    try {
      return { id, secreto: descifrar(cif, "drive"), origen: "aplicacion" };
    } catch {
      /* clave de cifrado distinta (copia de otra instalación): hay que volver a escribirlas */
    }
  }
  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) return { id: process.env.GOOGLE_CLIENT_ID, secreto: process.env.GOOGLE_CLIENT_SECRET, origen: "env" };
  return null;
}

export async function guardarCredenciales(ej: Ejecutor, id: string, secreto: string): Promise<void> {
  const limpio = { id: id.trim(), secreto: secreto.trim() };
  if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(limpio.id)) throw new HttpError(400, "El ID de cliente no parece válido: termina en «.apps.googleusercontent.com».");
  if (limpio.secreto.length < 10) throw new HttpError(400, "Falta el secreto de cliente.");
  await ej.insert(ajustes).values({ clave: CLAVE_CLIENT_ID, valor: limpio.id }).onConflictDoUpdate({ target: ajustes.clave, set: { valor: limpio.id } });
  const cif = cifrar(limpio.secreto, "drive");
  await ej.insert(ajustes).values({ clave: CLAVE_CLIENT_SECRETO, valor: cif }).onConflictDoUpdate({ target: ajustes.clave, set: { valor: cif } });
}

export async function borrarCredenciales(ej: Ejecutor): Promise<void> {
  await ej.delete(ajustes).where(eq(ajustes.clave, CLAVE_CLIENT_ID));
  await ej.delete(ajustes).where(eq(ajustes.clave, CLAVE_CLIENT_SECRETO));
}

/** Dirección pública con la que se está usando la aplicación (detrás de Tailscale o Cloudflare llega en las cabeceras). */
export function origenDe(req: Request): string {
  const h = req.headers;
  const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const host = h.get("x-forwarded-host")?.split(",")[0]?.trim() ?? h.get("host") ?? new URL(req.url).host;
  return `${proto ?? new URL(req.url).protocol.replace(":", "")}://${host}`;
}

export const urlRedireccion = (origen: string): string => `${origen.replace(/\/+$/, "")}/api/admin/drive/callback`;

/* ---- «state» firmado contra CSRF ---- */

function firma(datos: string): string {
  const secreto = process.env.APP_SECRET ?? "";
  return createHmac("sha256", secreto).update(`drive-state:${datos}`).digest("base64url");
}

export function crearState(idUsuario: number, ahora = Date.now()): string {
  const cuerpo = `${idUsuario}.${ahora + 10 * 60 * 1000}.${randomBytes(8).toString("base64url")}`;
  return `${cuerpo}.${firma(cuerpo)}`;
}

export function validarState(state: string, idUsuario: number, ahora = Date.now()): boolean {
  const partes = state.split(".");
  if (partes.length !== 4) return false;
  const cuerpo = partes.slice(0, 3).join(".");
  const esperada = Buffer.from(firma(cuerpo));
  const recibida = Buffer.from(partes[3]);
  if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) return false;
  return Number(partes[0]) === idUsuario && Number(partes[1]) > ahora;
}

export function urlAutorizacion(state: string, cred: CredencialesGoogle, origen: string): string {
  const p = new URLSearchParams({
    client_id: cred.id,
    redirect_uri: urlRedireccion(origen),
    response_type: "code",
    scope: ALCANCE,
    access_type: "offline",
    prompt: "consent",
    // Al dar permiso, Google enseña un selector para elegir la carpeta: así `drive.file` alcanza también a una creada a mano
    trigger_onepick: "true",
    allow_folder_selection: "true",
    mimetypes: MIME_CARPETA,
    state,
  });
  return `${URL_AUTORIZACION}?${p.toString()}`;
}

/* ---- Tokens ---- */

async function pedirToken(cred: CredencialesGoogle, cuerpo: Record<string, string>): Promise<{ access_token: string; refresh_token?: string; error?: string }> {
  const r = await fetch(URL_TOKEN, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: cred.id, client_secret: cred.secreto, ...cuerpo }) });
  const json = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string; error_description?: string };
  if (!r.ok || !json.access_token) {
    const e = new HttpError(r.status === 400 || r.status === 401 ? 401 : 502, json.error_description ?? json.error ?? "Google no aceptó la petición");
    (e as HttpError & { invalidGrant?: boolean }).invalidGrant = json.error === "invalid_grant";
    throw e;
  }
  return { access_token: json.access_token, refresh_token: json.refresh_token };
}

/** Guarda la conexión tras el consentimiento de Google. */
export async function completarConexion(ej: Ejecutor, codigo: string, origen: string, elegidos: string[] = []): Promise<{ email: string | null; carpeta: string | null }> {
  const cred = await leerCredenciales(ej);
  if (!cred) throw new HttpError(409, "Faltan las credenciales de Google: escríbelas en Configuración › Copias de seguridad › Google Drive.");
  const t = await pedirToken(cred, { grant_type: "authorization_code", code: codigo, redirect_uri: urlRedireccion(origen) });
  const r = await guardarConexion(ej, t);
  return { ...r, carpeta: await usarCarpetaElegida(ej, t.access_token, elegidos) };
}

/** Si en el selector de Google se eligió una carpeta, las copias van a ella. Sin elegir ninguna se busca o crea por nombre, como siempre. */
async function usarCarpetaElegida(ej: Ejecutor, token: string, elegidos: string[]): Promise<string | null> {
  for (const id of elegidos) {
    if (!/^[\w-]{10,}$/.test(id)) continue;
    const r = await api(token, `${API}/files/${id}?fields=id,name,mimeType,trashed`);
    if (!r.ok) continue;
    const f = (await r.json()) as { name?: string; mimeType?: string; trashed?: boolean };
    if (f.mimeType !== MIME_CARPETA || f.trashed || !f.name) continue;
    const nombre = f.name;
    await ej.transaction(async (tx) => {
      await tx.insert(ajustes).values({ clave: "backup_drive_carpeta", valor: nombre }).onConflictDoUpdate({ target: ajustes.clave, set: { valor: nombre } });
      await tx.update(conexionDrive).set({ carpetaId: id }).where(eq(conexionDrive.id, 1));
    });
    return nombre;
  }
  return null;
}

/** Guarda la conexión con los permisos que acaba de dar Google (flujo web o código de dispositivo). */
async function guardarConexion(ej: Ejecutor, t: { access_token: string; refresh_token?: string }): Promise<{ email: string | null }> {
  if (!t.refresh_token) throw new HttpError(400, "Google no ha devuelto permiso permanente. Vuelve a conectar y acepta todos los permisos.");
  let email: string | null = null;
  try {
    const r = await fetch(`${API}/about?fields=user(emailAddress)`, { headers: { Authorization: `Bearer ${t.access_token}` } });
    if (r.ok) email = ((await r.json()) as { user?: { emailAddress?: string } }).user?.emailAddress ?? null;
  } catch {
    /* el correo es solo informativo */
  }
  const valores = { refreshTokenCifrado: cifrar(t.refresh_token, "drive"), email, carpetaId: null, conectadaEn: new Date(), requiereReconexion: false };
  await ej.insert(conexionDrive).values({ id: 1, ...valores }).onConflictDoUpdate({ target: conexionDrive.id, set: valores });
  return { email };
}

export interface InicioDispositivo {
  /** Código corto que la persona escribe en la página de Google. */
  codigoUsuario: string;
  /** Página de Google donde se escribe (google.com/device). */
  url: string;
  /** Identificador interno para preguntar si ya se ha dado permiso. */
  codigoDispositivo: string;
  /** Segundos que hay que esperar entre preguntas. */
  intervalo: number;
  /** Segundos que dura el código. */
  caduca: number;
}

const URL_DISPOSITIVO = "https://oauth2.googleapis.com/device/code";

/**
 * Conexión sin direcciones de vuelta (ideal para la Raspberry): Google da un código corto, la persona lo escribe en
 * google.com/device desde cualquier móvil u ordenador, elige su cuenta y da permiso. Necesita una «llave» de tipo
 * «dispositivos de entrada limitada».
 */
export async function iniciarDispositivo(ej: Ejecutor): Promise<InicioDispositivo> {
  const cred = await leerCredenciales(ej);
  if (!cred) throw new HttpError(409, "Faltan las credenciales de Google.");
  const r = await fetch(URL_DISPOSITIVO, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: cred.id, scope: ALCANCE }) });
  const j = (await r.json().catch(() => ({}))) as { device_code?: string; user_code?: string; verification_url?: string; expires_in?: number; interval?: number; error?: string; error_description?: string };
  if (!r.ok || !j.device_code || !j.user_code) {
    throw new HttpError(502, j.error === "invalid_client" || j.error === "unauthorized_client" ? "Esta llave de Google no sirve para conectar con código. Hace falta una de tipo «dispositivos de entrada limitada»." : (j.error_description ?? j.error ?? "Google no ha dado el código de conexión"));
  }
  return { codigoUsuario: j.user_code, url: j.verification_url ?? "https://www.google.com/device", codigoDispositivo: j.device_code, intervalo: Math.max(3, j.interval ?? 5), caduca: j.expires_in ?? 1800 };
}

export type SondeoDispositivo = { estado: "pendiente" | "lento" | "denegado" | "caducado" } | { estado: "conectado"; email: string | null };

/** Pregunta a Google si la persona ya ha dado permiso; si sí, guarda la conexión. */
export async function sondearDispositivo(ej: Ejecutor, codigoDispositivo: string): Promise<SondeoDispositivo> {
  const cred = await leerCredenciales(ej);
  if (!cred) throw new HttpError(409, "Faltan las credenciales de Google.");
  const r = await fetch(URL_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: cred.id, client_secret: cred.secreto, device_code: codigoDispositivo, grant_type: "urn:ietf:params:oauth:grant-type:device_code" }),
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string };
  if (r.ok && j.access_token) return { estado: "conectado", ...(await guardarConexion(ej, { access_token: j.access_token, refresh_token: j.refresh_token })) };
  switch (j.error) {
    case "authorization_pending":
      return { estado: "pendiente" };
    case "slow_down":
      return { estado: "lento" };
    case "access_denied":
      return { estado: "denegado" };
    case "expired_token":
      return { estado: "caducado" };
    default:
      throw new HttpError(502, "Google no ha aceptado la conexión. Vuelve a intentarlo.");
  }
}

export async function desconectar(ej: Ejecutor): Promise<void> {
  await ej.delete(conexionDrive).where(eq(conexionDrive.id, 1));
}

export interface EstadoDrive {
  configurado: boolean;
  conectado: boolean;
  requiereReconexion: boolean;
  email: string | null;
  carpetaId: string | null;
  /** Id de cliente guardado (nunca el secreto) y de dónde sale. */
  clientId: string | null;
  credencialesEn: "aplicacion" | "env" | null;
}

export async function estadoDrive(ej: Ejecutor): Promise<EstadoDrive> {
  const [c] = await ej.select().from(conexionDrive).where(eq(conexionDrive.id, 1));
  const cred = await leerCredenciales(ej);
  return { clientId: cred?.id ?? null, credencialesEn: cred?.origen ?? null, configurado: Boolean(cred), conectado: Boolean(c), requiereReconexion: c?.requiereReconexion ?? false, email: c?.email ?? null, carpetaId: c?.carpetaId ?? null };
}

async function tokenDeAcceso(ej: Ejecutor): Promise<string> {
  const [c] = await ej.select().from(conexionDrive).where(eq(conexionDrive.id, 1));
  if (!c) throw new HttpError(409, "Google Drive no está conectado");
  const cred = await leerCredenciales(ej);
  if (!cred) throw new HttpError(409, "Faltan las credenciales de Google (Configuración › Copias de seguridad › Google Drive)");
  try {
    return (await pedirToken(cred, { grant_type: "refresh_token", refresh_token: descifrar(c.refreshTokenCifrado, "drive") })).access_token;
  } catch (e) {
    if ((e as { invalidGrant?: boolean }).invalidGrant) {
      await ej.update(conexionDrive).set({ requiereReconexion: true }).where(eq(conexionDrive.id, 1));
      throw new HttpError(409, "El permiso de Google Drive ha caducado o se ha revocado. Vuelve a conectar.");
    }
    throw e;
  }
}

async function api(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` } });
}

/** Carpeta «GestorVentasPi-Copias» (se crea la primera vez; con `drive.file` solo se ven las carpetas creadas por la app). */
async function asegurarCarpeta(ej: Ejecutor, token: string): Promise<string> {
  const [c] = await ej.select().from(conexionDrive).where(eq(conexionDrive.id, 1));
  if (c?.carpetaId) {
    const r = await api(token, `${API}/files/${c.carpetaId}?fields=id,trashed`);
    if (r.ok && !((await r.json()) as { trashed?: boolean }).trashed) return c.carpetaId;
  }
  const nombreCarpeta = (await leerAjustesCopias(ej)).driveCarpeta;
  const q = encodeURIComponent(`name='${nombreCarpeta.replace(/['\\]/g, "\\$&")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const buscar = await api(token, `${API}/files?q=${q}&fields=files(id)&spaces=drive`);
  let id: string | undefined;
  if (buscar.ok) id = ((await buscar.json()) as { files?: { id: string }[] }).files?.[0]?.id;
  if (!id) {
    const crear = await api(token, `${API}/files?fields=id`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: nombreCarpeta, mimeType: "application/vnd.google-apps.folder" }) });
    if (!crear.ok) throw new HttpError(502, "No se pudo crear la carpeta en Google Drive");
    id = ((await crear.json()) as { id: string }).id;
  }
  await ej.update(conexionDrive).set({ carpetaId: id }).where(eq(conexionDrive.id, 1));
  return id;
}

async function esperar(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

/** Subida reanudable por trozos con reintentos. Devuelve el id del fichero en Drive. */
async function subirReanudable(token: string, ruta: string, nombre: string, carpetaId: string, espera = 1500): Promise<string> {
  const total = (await stat(/*turbopackIgnore: true*/ ruta)).size;
  const inicio = await api(token, `${API_SUBIDA}?uploadType=resumable&fields=id`, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": "application/octet-stream", "X-Upload-Content-Length": String(total) },
    body: JSON.stringify({ name: nombre, parents: [carpetaId] }),
  });
  const sesion = inicio.headers.get("location");
  if (!inicio.ok || !sesion) throw new HttpError(502, "Google Drive no aceptó iniciar la subida");

  const fichero = await open(/*turbopackIgnore: true*/ ruta, "r");
  try {
    let desde = 0;
    while (desde < total) {
      const hasta = Math.min(desde + trozo(), total) - 1;
      const buf = Buffer.alloc(hasta - desde + 1);
      await fichero.read(buf, 0, buf.length, desde);
      let hecho = false;
      let ultimoError = "";
      for (let intento = 0; intento < 4 && !hecho; intento++) {
        try {
          const r = await fetch(sesion, { method: "PUT", headers: { "Content-Length": String(buf.length), "Content-Range": `bytes ${desde}-${hasta}/${total}` }, body: buf });
          if (r.status === 200 || r.status === 201) return ((await r.json()) as { id: string }).id;
          if (r.status === 308) hecho = true;
          else ultimoError = `HTTP ${r.status}`;
        } catch (e) {
          ultimoError = e instanceof Error ? e.message : "error de red";
        }
        if (!hecho) await esperar(espera * (intento + 1));
      }
      if (!hecho) throw new HttpError(502, `La subida a Google Drive se interrumpió (${ultimoError})`);
      desde = hasta + 1;
    }
    if (total === 0) throw new HttpError(400, "La copia está vacía");
    throw new HttpError(502, "Google Drive no confirmó la subida");
  } finally {
    await fichero.close();
  }
}

/** Sube una copia local a Drive y anota el id. */
export async function subirCopiaADrive(ej: Ejecutor, idCopia: number, espera = 1500): Promise<{ driveFileId: string }> {
  const { fila } = await obtenerCopia(ej, idCopia);
  if (fila.driveFileId) return { driveFileId: fila.driveFileId };
  const token = await tokenDeAcceso(ej);
  const carpeta = await asegurarCarpeta(ej, token);
  const id = await subirReanudable(token, path.join(/*turbopackIgnore: true*/ dirCopias(), fila.nombre), fila.nombre, carpeta, espera);
  await ej.update(copiasSeguridad).set({ driveFileId: id, subidaDriveEn: new Date() }).where(eq(copiasSeguridad.id, idCopia));
  const { driveMaximo } = await leerAjustesCopias(ej);
  if (driveMaximo > 0) {
    // La copia ya está a salvo en Drive: si la limpieza falla, se repite en la siguiente subida
    await recortarDrive(ej, token, carpeta, driveMaximo).catch((e: unknown) => console.error("Limpieza de copias en Drive:", e instanceof Error ? e.message : e));
  }
  return { driveFileId: id };
}

/** Deja en la carpeta de Drive las `maximo` copias subidas más recientemente. Solo mira copias de la aplicación (gv_….dump), nunca otros archivos. */
async function recortarDrive(ej: Ejecutor, token: string, carpeta: string, maximo: number): Promise<number> {
  const q = encodeURIComponent(`'${carpeta}' in parents and trashed=false`);
  const r = await api(token, `${API}/files?q=${q}&fields=files(id,name)&orderBy=createdTime%20desc&pageSize=1000&spaces=drive`);
  if (!r.ok) throw new HttpError(502, "Google Drive no dio la lista de copias");
  const copias = (((await r.json()) as { files?: { id: string; name: string }[] }).files ?? []).filter((f) => /^gv_.+\.dump$/.test(f.name));
  const sobran = copias.slice(maximo).map((f) => f.id);
  const quitadas: string[] = [];
  for (const id of sobran) {
    const d = await api(token, `${API}/files/${id}`, { method: "DELETE" });
    if (d.ok || d.status === 404) quitadas.push(id);
  }
  if (quitadas.length > 0) await ej.update(copiasSeguridad).set({ driveFileId: null, subidaDriveEn: null }).where(inArray(copiasSeguridad.driveFileId, quitadas));
  return quitadas.length;
}

/**
 * ¿Toca subir a Drive la copia automática de hoy? «todas»: siempre; «semanal»/«mensual»: solo si hace una semana (o un mes) que
 * no se sube ninguna, para no llenar el Drive con una copia diaria.
 */
export async function tocaSubirAutomatica(ej: Ejecutor, frecuencia: "todas" | "semanal" | "mensual", ahora = new Date()): Promise<boolean> {
  if (frecuencia === "todas") return true;
  const [u] = await ej.select({ cuando: sql<Date | null>`max(${copiasSeguridad.subidaDriveEn})` }).from(copiasSeguridad);
  if (!u?.cuando) return true;
  const dias = frecuencia === "semanal" ? 6.5 : 27;
  return ahora.getTime() - new Date(u.cuando).getTime() >= dias * 86_400_000;
}

/** Quita una copia de Drive (el archivo local se conserva) y la marca como no subida. */
export async function quitarDeDrive(ej: Ejecutor, idCopia: number): Promise<void> {
  const { fila } = await obtenerCopia(ej, idCopia);
  if (!fila.driveFileId) return;
  await borrarEnDrive(ej, [fila.driveFileId]);
  await ej.update(copiasSeguridad).set({ driveFileId: null, subidaDriveEn: null }).where(eq(copiasSeguridad.id, idCopia));
}

/** Borra de Drive archivos de la propia carpeta (nunca otros). */
export async function borrarEnDrive(ej: Ejecutor, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const token = await tokenDeAcceso(ej);
  const carpeta = await asegurarCarpeta(ej, token);
  let n = 0;
  for (const id of ids) {
    const info = await api(token, `${API}/files/${id}?fields=parents`);
    if (!info.ok) continue;
    const padres = ((await info.json()) as { parents?: string[] }).parents ?? [];
    if (!padres.includes(carpeta)) continue;
    const r = await api(token, `${API}/files/${id}`, { method: "DELETE" });
    if (r.ok || r.status === 404) n++;
  }
  return n;
}
