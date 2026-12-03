import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { HttpError, requireSession } from "@/lib/auth/sesion";
import { leerJson, manejar } from "@/lib/http";
import { esCampoSobre } from "@/lib/correo";
import { expedientesConCorreoEnviado, fijarSobre, historialSobres } from "@/lib/servicios/correo";

export const dynamic = "force-dynamic";

/**
 * `?campo=fecha_entrega`: los expedientes a los que ya se ha enviado el correo de esa fecha (con el botón ✉️), con cuándo.
 * `?historial=ID`: lo hecho a mano con los botones de envío de ese expediente (WhatsApp abiertos y cambios de color).
 */
export const GET = manejar(async (req: Request) => {
  const u = await requireSession("no_invitado");
  const p = new URL(req.url).searchParams;
  const historial = p.get("historial");
  if (historial !== null) {
    const id = Number(historial);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "Falta el expediente");
    return NextResponse.json({ success: true, data: await historialSobres(db, u, id) });
  }
  const campo = p.get("campo") ?? "";
  if (!esCampoSobre(campo)) throw new HttpError(400, "Fecha no válida");
  return NextResponse.json({
    success: true,
    data: await expedientesConCorreoEnviado(db, campo),
  });
});

const esquema = z.object({
  idExpediente: z.number().int().positive(),
  campo: z.string().refine(esCampoSobre, "Fecha no válida"),
  verde: z.boolean(),
  /** Texto del WhatsApp que se ha abierto (para el histórico). */
  texto: z.string().max(10000).optional(),
  /** A quién se ha enviado (teléfono o nombre). */
  para: z.string().max(255).optional(),
});

/** Pone a mano un sobre en verde o lo devuelve a azul (y lo apunta en el histórico). */
export const POST = manejar(async (req: Request) => {
  const u = await requireSession("no_invitado");
  await fijarSobre(db, u, await leerJson(req, esquema));
  return NextResponse.json({ success: true });
});
