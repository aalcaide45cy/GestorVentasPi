import { NOMBRE_PLANTILLA_REENVIO_ENTREGA, type PlantillaDto } from "@/lib/correo";

/** Plantilla para un reenvío: la elegida en Ajustes; si no hay, en la fecha de entrega «Cambiar Fecha Entrega» (si existe) y, si no, la de siempre. */
export async function plantillaDeReenvio(
  reenvio: number | null,
  primera: number | null,
  campo: string,
): Promise<number | null> {
  if (reenvio) return reenvio;
  if (campo !== "fecha_entrega") return primera;
  try {
    const r = await fetch("/api/correo/plantillas");
    const j = (await r.json()) as { data?: PlantillaDto[] };
    const buscada = NOMBRE_PLANTILLA_REENVIO_ENTREGA.toLowerCase();
    return (
      j.data?.find((p) => p.nombre.trim().toLowerCase() === buscada)?.id ??
      primera
    );
  } catch {
    return primera;
  }
}

/** ¿Hay ya un correo de ese botón para ese expediente en la cola sin enviar? (Para no dejar otro igual sin querer.) */
export async function hayCorreoEnCola(idExpediente: number, campo: string): Promise<boolean> {
  try {
    const q = new URLSearchParams({ id_expediente: String(idExpediente), estados: "borrador,programado,enviando,error" });
    const r = await fetch(`/api/correo/cola?${q}`);
    if (!r.ok) return false;
    const j = (await r.json()) as { data?: { campo: string | null }[] };
    return (j.data ?? []).some((c) => c.campo === campo);
  } catch {
    return false;
  }
}
