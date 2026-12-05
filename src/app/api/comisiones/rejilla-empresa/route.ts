import { NextResponse } from "next/server";
import { db } from "@/db";
import { HttpError, requireSession } from "@/lib/auth/sesion";
import { errorJson, leerIdQuery, leerJsonCrudo, manejar } from "@/lib/http";
import { usuarioObjetivo } from "@/lib/servicios/alcance-comisiones";
import { MAX_BYTES_OCR } from "@/lib/servicios/ocr";
import { borrarRejillaEmpresa, corregirLectura, detalleRejillaEmpresa, listarRejillasEmpresa, pasarAdicionales, subirRejillaEmpresa, validarLinea, validarRejillaEmpresa } from "@/lib/servicios/rejilla-empresa";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Rejillas de la empresa del formato nuevo (escaneadas). GET sin id: la lista; con ?id=: el detalle con el cruce.
 * POST (cuerpo = el fichero): la lee por OCR y la guarda. PUT ?id=&accion=validar (una línea)|validar-rejilla|corregir|adicionales. DELETE ?id=.
 */
export const GET = manejar(async (req: Request) => {
  const u = await requireSession("no_invitado");
  const usuario = usuarioObjetivo(u, req);
  const id = leerIdQuery(req);
  return NextResponse.json({ success: true, data: id ? await detalleRejillaEmpresa(db, usuario, id) : await listarRejillasEmpresa(db, usuario) });
});

export const POST = manejar(async (req: Request) => {
  const u = await requireSession("no_invitado");
  const usuario = usuarioObjetivo(u, req);
  const largo = Number(req.headers.get("content-length") ?? 0);
  if (largo > MAX_BYTES_OCR) throw new HttpError(413, "El fichero es demasiado grande.");
  const q = new URL(req.url).searchParams;
  const mes = q.get("mes");
  const nombre = q.get("nombre") ?? "";
  const datos = Buffer.from(await req.arrayBuffer());
  return NextResponse.json({ success: true, data: await subirRejillaEmpresa(db, usuario, datos, nombre, mes && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes) ? mes : null) }, { status: 201 });
});

export const PUT = manejar(async (req: Request) => {
  const u = await requireSession("no_invitado");
  const usuario = usuarioObjetivo(u, req);
  const id = leerIdQuery(req);
  if (!id) return errorJson(400, "Falta el ID");
  const accion = new URL(req.url).searchParams.get("accion");
  if (accion === "validar") await validarLinea(db, usuario, id, await leerJsonCrudo(req));
  else if (accion === "corregir") await corregirLectura(db, usuario, id, await leerJsonCrudo(req));
  else if (accion === "validar-rejilla") {
    const cuerpo = await leerJsonCrudo(req);
    await validarRejillaEmpresa(db, usuario, id, cuerpo.validada === true);
  } else if (accion === "adicionales") return NextResponse.json({ success: true, data: await pasarAdicionales(db, usuario, id) });
  else return errorJson(400, "Acción no válida");
  return NextResponse.json({ success: true });
});

export const DELETE = manejar(async (req: Request) => {
  const u = await requireSession("no_invitado");
  const id = leerIdQuery(req);
  if (!id) return errorJson(400, "Falta el ID");
  await borrarRejillaEmpresa(db, usuarioObjetivo(u, req), id);
  return NextResponse.json({ success: true });
});
