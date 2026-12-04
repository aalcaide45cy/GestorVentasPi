import { NextResponse } from "next/server";
import { db } from "@/db";
import { requireSession } from "@/lib/auth/sesion";
import { errorJson, leerIdQuery, leerJsonCrudo, manejar } from "@/lib/http";
import { mesDeQuery, usuarioObjetivo } from "@/lib/servicios/alcance-comisiones";
import { actualizarConceptoMes, crearConceptoMes, eliminarConceptoMes, listarConceptosMes } from "@/lib/servicios/conceptos-mes";

export const dynamic = "force-dynamic";

/** Conceptos mensuales de la rejilla (servicios, calidad, regularización, otros ajustes) de un vendedor y mes. */
export const GET = manejar(async (req: Request) => {
  const u = await requireSession("no_invitado");
  return NextResponse.json({ success: true, data: await listarConceptosMes(db, usuarioObjetivo(u, req), mesDeQuery(req)) });
});

export const POST = manejar(async (req: Request) => {
  const u = await requireSession("no_invitado");
  return NextResponse.json({ success: true, data: await crearConceptoMes(db, usuarioObjetivo(u, req), await leerJsonCrudo(req)) }, { status: 201 });
});

export const PUT = manejar(async (req: Request) => {
  const u = await requireSession("no_invitado");
  const id = leerIdQuery(req);
  if (!id) return errorJson(400, "Falta el ID");
  return NextResponse.json({ success: true, data: await actualizarConceptoMes(db, usuarioObjetivo(u, req), id, await leerJsonCrudo(req)) });
});

export const DELETE = manejar(async (req: Request) => {
  const u = await requireSession("no_invitado");
  const id = leerIdQuery(req);
  if (!id) return errorJson(400, "Falta el ID");
  await eliminarConceptoMes(db, usuarioObjetivo(u, req), id);
  return NextResponse.json({ success: true });
});
