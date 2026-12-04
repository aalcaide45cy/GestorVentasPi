import { NextResponse } from "next/server";
import { db } from "@/db";
import { requireSession } from "@/lib/auth/sesion";
import { errorJson, leerIdQuery, manejar } from "@/lib/http";
import { usuarioObjetivo } from "@/lib/servicios/alcance-comisiones";
import { paginaRejillaEmpresa } from "@/lib/servicios/rejilla-empresa";

export const dynamic = "force-dynamic";

/** Una cara de la rejilla escaneada, ya derecha (JPEG). */
export const GET = manejar(async (req: Request) => {
  const u = await requireSession("no_invitado");
  const id = leerIdQuery(req);
  const n = leerIdQuery(req, "n");
  if (!id || !n) return errorJson(400, "Faltan el ID o la página");
  const img = await paginaRejillaEmpresa(db, usuarioObjetivo(u, req), id, n);
  return new NextResponse(new Uint8Array(img), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" } });
});
