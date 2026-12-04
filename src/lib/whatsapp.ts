/** Mensaje de WhatsApp al cliente con los datos de su vehículo y de la entrega (funciones puras). */

export const CLAVE_PLANTILLA_WHATSAPP = "exp-whatsapp-plantilla";
/** Con qué «campo» se guarda el color del botón (misma tabla que los sobres de las fechas). */
export const CAMPO_WHATSAPP = "whatsapp";

export const PLANTILLA_WHATSAPP = `Estimad@ {nombre},

• Le remito datos de su vehículo
    ◦ Matrícula: {matricula}
    ◦ Fecha de Matrícula: {fecha_matricula}
    ◦ Bastidor: {bastidor}
• La entrega la tenemos prevista para:
    ◦ Día: {dia}
    ◦ Hora: {hora}
    ◦ Rogamos máxima puntualidad.
[retoma]
• En el caso de entregar un vehículo como forma de pago, deberá traer la siguiente documentación del vehículo:
    ◦ Los 2 juegos de llaves
    ◦ El permiso de circulación
    ◦ Ficha técnica e impuesto municipal del año vigente
    ◦ El libro de mantenimiento y garantía
    ◦ Facturas de los últimos mantenimientos o reparaciones
    ◦ El manual de uso
    ◦ ITV
    ◦ Anote los kilómetros con los que nos entrega el vehículo
    ◦ Si se financió el vehículo, aportar documento del levantamiento de la reserva de dominio
[/retoma]`;

export interface DatosWhatsapp {
  nombre: string;
  matricula: string;
  fecha_matricula: string;
  bastidor: string;
  dia: string;
  hora: string;
}

const NOMBRES: Record<keyof DatosWhatsapp, string> = {
  nombre: "nombre del cliente",
  matricula: "matrícula",
  fecha_matricula: "fecha de matrícula",
  bastidor: "bastidor",
  dia: "día de entrega",
  hora: "hora de entrega",
};

/**
 * Rellena una plantilla. La línea de un dato que falta se quita (y se devuelve en `faltan`, salvo los opcionales), y lo que va entre
 * [retoma] y [/retoma] solo sale si el cliente entrega un vehículo.
 */
function rellenar(plantilla: string, datos: Record<string, string>, nombres: Record<string, string>, opcionales: string[], conRetoma: boolean): { texto: string; faltan: string[] } {
  const faltan = new Set<string>();
  const base = plantilla.replace(/\r/g, "").replace(/\[retoma\]\n?([\s\S]*?)\[\/retoma\]\n?/g, (_t, dentro: string) => (conRetoma ? dentro : ""));
  const lineas = base.split("\n").flatMap((linea) => {
    let vacia = false;
    const nueva = linea.replace(/\{(\w+)\}/g, (texto, clave: string) => {
      if (!(clave in nombres)) return texto;
      const valor = (datos[clave] ?? "").trim();
      if (!valor) {
        vacia = true;
        if (!opcionales.includes(clave)) faltan.add(nombres[clave]);
      }
      return valor;
    });
    return vacia ? [] : [nueva];
  });
  return { texto: lineas.join("\n").trim(), faltan: [...faltan] };
}

export const redactarWhatsapp = (plantilla: string, datos: DatosWhatsapp, conRetoma: boolean) => rellenar(plantilla, { ...datos }, NOMBRES, [], conRetoma);

/* ---------------- Aviso al compañero que lleva los seguros ---------------- */

export const CLAVE_SEGURO_NOMBRE = "exp-whatsapp-seguro-nombre";
export const CLAVE_SEGURO_TELEFONO = "exp-whatsapp-seguro-telefono";
export const CLAVE_SEGURO_PLANTILLA = "exp-whatsapp-seguro-plantilla";
export const CAMPO_WHATSAPP_SEGURO = "whatsapp_seguro";

export const PLANTILLA_SEGURO = `Buenas {companero},
Necesito que contactes con este cliente.

*Cliente*
• Nombre: {nombre}
• Teléfono: {telefono}
• Email: {email}

*Vehículo*
• Marca y modelo: {vehiculo}
• Matrícula: {matricula}
• Bastidor: {bastidor}
• Entrega prevista: {entrega}

Llámale para mirarle el seguro.

Gracias.`;

export interface DatosSeguro {
  companero: string;
  nombre: string;
  telefono: string;
  email: string;
  vehiculo: string;
  matricula: string;
  bastidor: string;
  entrega: string;
}

const NOMBRES_SEGURO: Record<keyof DatosSeguro, string> = {
  companero: "nombre del compañero",
  nombre: "nombre del cliente",
  telefono: "teléfono del cliente",
  email: "email del cliente",
  vehiculo: "marca y modelo",
  matricula: "matrícula",
  bastidor: "bastidor",
  entrega: "fecha de entrega",
};

export function redactarSeguro(plantilla: string, datos: DatosSeguro) {
  // Sin nombre del compañero se saluda igualmente («Buenas,»)
  const base = datos.companero.trim() ? plantilla : plantilla.replace(/ \{companero\}/g, "");
  return rellenar(base, { ...datos }, NOMBRES_SEGURO, ["entrega"], false);
}

/** Número tal como lo pide WhatsApp (solo cifras y con prefijo; un número español de 9 cifras recibe el 34). Vacío si no es un móvil utilizable. */
export function numeroWhatsapp(telefono: string): string {
  let n = telefono.replace(/\D/g, "");
  if (n.startsWith("00")) n = n.slice(2);
  if (n.length === 9) return /^[67]/.test(n) ? `34${n}` : "";
  return n.length >= 10 && n.length <= 15 ? n : "";
}

/**
 * Enlace para abrir WhatsApp con el texto escrito. Se usa api.whatsapp.com/send y no wa.me: la redirección de wa.me
 * vuelve a codificar el texto y estropea los emoticonos (salen como «�» o desaparecen).
 */
export const enlaceWhatsapp = (numero: string, texto: string): string => `https://api.whatsapp.com/send?phone=${numero}&text=${encodeURIComponent(texto)}`;

/* ---------------- Tiempos de entrega (botón del coche 🚗 en la fecha de expediente) ---------------- */

/** Con qué «campo» se guarda el color del botón del coche (misma tabla que los sobres de las fechas). */
export const CAMPO_WHATSAPP_TIEMPOS = "whatsapp_tiempos";

export const PLANTILLA_TIEMPOS = `Buenas que tal? La fecha estimada de tu nuevo coche es entre el {desde} y el {hasta}, es una estimación, así que es posible que varíe. Te iré informando según evolucione, que pases buen día 😊👍`;

export const PLANTILLA_TIEMPOS_RETRASO = `Buenas que tal? La fecha estimada de tu nuevo coche es entre el {desde} y el {hasta}, es una estimación, así que es posible que varíe. Estamos teniendo retrasos. Estamos reclamando todos los días a logística para que lo tengas lo antes posible. Te iré informando según evolucione, que pases buen día 😊👍`;

/** Días por defecto de margen: si el «hasta» llega a menos de estos días de la fecha acordada con el cliente (o la pasa), se considera retraso. */
export const MARGEN_RETRASO_POR_DEFECTO = 7;

const FECHA = String.raw`(\d{1,2}\/\d{1,2}\/\d{4})`;
const ESPACIO = String.raw`(?:\s|&#x9;|:)*`;

/**
 * Saca del texto pegado del pedido (Intranet) las fechas del mensaje: «desde» es la «Fecha Probable Disponibilidad» (si no está, el primer «min»),
 * «hasta» es el primer «max» y «acordada» la «Fecha de entrega cliente acordada». Las que no encuentra se quedan vacías.
 */
export function extraerFechasPedido(texto: string): { desde: string; hasta: string; acordada: string } {
  const buscar = (re: RegExp) => re.exec(texto)?.[1] ?? "";
  const desde = buscar(new RegExp(String.raw`Fecha\s+Probable\s+Disponibilidad${ESPACIO}${FECHA}`, "i")) || buscar(new RegExp(String.raw`\bmin\s+${FECHA}`, "i"));
  const hasta = buscar(new RegExp(String.raw`\bmax\s+${FECHA}`, "i"));
  const acordada = buscar(new RegExp(String.raw`Fecha\s+de\s+entrega\s+cliente\s+acordada${ESPACIO}${FECHA}`, "i"));
  return { desde, hasta, acordada };
}

/** «dd/mm/aaaa» a fecha (null si no es una fecha). */
export function fechaDeTexto(t: string): Date | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t.trim());
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}

/**
 * ¿Hay riesgo de retraso? Sí si el final del rango («hasta») pasa de la fecha acordada con el cliente o llega a menos de `margen` días de ella.
 * `dias` es lo que falta del «hasta» a la acordada (negativo si la pasa). Sin las dos fechas, no se puede saber (`retraso` es null).
 */
export function evaluarRetraso(hasta: string, acordada: string, margen: number): { retraso: boolean | null; dias: number | null } {
  const h = fechaDeTexto(hasta);
  const a = fechaDeTexto(acordada);
  if (!h || !a) return { retraso: null, dias: null };
  const dias = Math.round((a.getTime() - h.getTime()) / 86_400_000);
  return { retraso: dias <= margen, dias };
}

/** Rellena un texto con {cliente}, {desde}, {hasta} y {acordada}. Lo que falta se queda como «{dato}» para que se vea y se pueda escribir a mano; `faltan` lo avisa. */
export function redactarTiempos(plantilla: string, datos: { cliente: string; desde: string; hasta: string; acordada: string }): { texto: string; faltan: string[] } {
  const nombres: Record<string, string> = { cliente: "nombre del cliente", desde: "fecha «desde»", hasta: "fecha «hasta»", acordada: "fecha acordada con el cliente" };
  const faltan = new Set<string>();
  const texto = plantilla.replace(/\r/g, "").replace(/\{(\w+)\}/g, (t, clave: string) => {
    if (!(clave in nombres)) return t;
    const valor = (datos[clave as keyof typeof datos] ?? "").trim();
    if (!valor) {
      faltan.add(nombres[clave]);
      return t;
    }
    return valor;
  });
  return { texto: texto.trim(), faltan: [...faltan] };
}

/** Bastidores (VIN de 17 caracteres, sin I, O ni Q, con letras y cifras) que aparecen en un texto, en mayúsculas y sin repetir. */
export function bastidoresEnTexto(texto: string): string[] {
  const vistos = new Set<string>();
  for (const m of texto.toUpperCase().matchAll(/(?<![A-Z0-9])[A-HJ-NPR-Z0-9]{17}(?![A-Z0-9])/g)) {
    const v = m[0];
    if (/[A-Z]/.test(v) && /\d/.test(v)) vistos.add(v);
  }
  return [...vistos];
}

export type ContrasteBastidor =
  | { estado: "vacio" }
  | { estado: "ok"; bastidor: string }
  | { estado: "distinto"; encontrados: string[]; delExpediente: string }
  | { estado: "sin_bastidor_en_texto" }
  | { estado: "expediente_sin_bastidor"; encontrados: string[] };

/** Contrasta el texto pegado del pedido con el bastidor del expediente, para no mandar los tiempos de otro coche. */
export function contrastarBastidor(pegado: string, vinExpediente: string | null | undefined): ContrasteBastidor {
  if (!pegado.trim()) return { estado: "vacio" };
  const encontrados = bastidoresEnTexto(pegado);
  const propio = (vinExpediente ?? "").replace(/\s/g, "").toUpperCase();
  if (!propio) return { estado: "expediente_sin_bastidor", encontrados };
  if (encontrados.length === 0) return pegado.toUpperCase().replace(/\s/g, "").includes(propio) ? { estado: "ok", bastidor: propio } : { estado: "sin_bastidor_en_texto" };
  return encontrados.includes(propio) ? { estado: "ok", bastidor: propio } : { estado: "distinto", encontrados, delExpediente: propio };
}
