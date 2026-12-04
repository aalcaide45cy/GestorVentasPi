import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Ejecutor } from "@/db";
import { comisionConceptosMes } from "@/db/schema";
import { HttpError } from "@/lib/auth/sesion";
import { ETIQUETAS_CONCEPTO_MES, TIPOS_CONCEPTO_MES, type TipoConceptoMes } from "@/lib/comisiones";
import { recalcularMes, type ResumenRecalculo } from "./liquidaciones";

/**
 * Conceptos mensuales de la rejilla de la empresa que no van ligados a ningún coche: venta de servicios, calidad del mes,
 * regularización del mes anterior y otros ajustes. Suman (o restan) al neto del mes; cada cambio recalcula la liquidación.
 */

export interface ConceptoMesDto {
  id: number;
  mes: string;
  tipo: TipoConceptoMes;
  concepto: string;
  importe: number;
  notas: string;
}

const esquema = z.object({
  mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mes no válido (AAAA-MM)"),
  tipo: z.enum(TIPOS_CONCEPTO_MES),
  concepto: z.string().trim().max(200).default(""),
  /** Céntimos; negativo para descontar. */
  importe: z.number().int("El importe debe ir en céntimos").min(-10_000_000).max(10_000_000),
  notas: z.string().trim().max(2000).default(""),
});

const aDto = (f: typeof comisionConceptosMes.$inferSelect): ConceptoMesDto => ({
  id: f.id,
  mes: f.mes,
  tipo: (TIPOS_CONCEPTO_MES as readonly string[]).includes(f.tipo) ? (f.tipo as TipoConceptoMes) : "otros",
  concepto: f.concepto,
  importe: f.importe,
  notas: f.notas,
});

export async function listarConceptosMes(ej: Ejecutor, idUsuario: number, mes: string): Promise<ConceptoMesDto[]> {
  const filas = await ej
    .select()
    .from(comisionConceptosMes)
    .where(and(eq(comisionConceptosMes.idUsuario, idUsuario), eq(comisionConceptosMes.mes, mes)))
    .orderBy(comisionConceptosMes.id);
  return filas.map(aDto);
}

const motivo = (accion: string, d: { tipo: TipoConceptoMes; importe: number }) => `${accion} concepto del mes: ${ETIQUETAS_CONCEPTO_MES[d.tipo]} (${(d.importe / 100).toFixed(2)} €)`;

export async function crearConceptoMes(ej: Ejecutor, idUsuario: number, entrada: unknown): Promise<{ concepto: ConceptoMesDto; recalculo: ResumenRecalculo }> {
  const d = esquema.parse(entrada);
  return ej.transaction(async (tx) => {
    const [fila] = await tx.insert(comisionConceptosMes).values({ idUsuario, ...d }).returning();
    const recalculo = await recalcularMes(tx, idUsuario, d.mes, motivo("Nuevo", d));
    return { concepto: aDto(fila), recalculo };
  });
}

export async function actualizarConceptoMes(ej: Ejecutor, idUsuario: number, id: number, entrada: unknown): Promise<{ concepto: ConceptoMesDto; recalculo: ResumenRecalculo[] }> {
  const d = esquema.parse(entrada);
  return ej.transaction(async (tx) => {
    const [antes] = await tx.select().from(comisionConceptosMes).where(and(eq(comisionConceptosMes.id, id), eq(comisionConceptosMes.idUsuario, idUsuario)));
    if (!antes) throw new HttpError(404, "Concepto no encontrado");
    const [fila] = await tx.update(comisionConceptosMes).set(d).where(eq(comisionConceptosMes.id, id)).returning();
    const recalculo = [await recalcularMes(tx, idUsuario, d.mes, motivo("Cambio de", d))];
    if (antes.mes !== d.mes) recalculo.push(await recalcularMes(tx, idUsuario, antes.mes, motivo("Cambio de", d)));
    return { concepto: aDto(fila), recalculo };
  });
}

export async function eliminarConceptoMes(ej: Ejecutor, idUsuario: number, id: number): Promise<ResumenRecalculo> {
  return ej.transaction(async (tx) => {
    const [antes] = await tx.delete(comisionConceptosMes).where(and(eq(comisionConceptosMes.id, id), eq(comisionConceptosMes.idUsuario, idUsuario))).returning();
    if (!antes) throw new HttpError(404, "Concepto no encontrado");
    const dto = aDto(antes);
    return recalcularMes(tx, idUsuario, antes.mes, motivo("Borrado", dto));
  });
}
