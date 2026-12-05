import { desc } from "drizzle-orm";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Ejecutor } from "@/db";
import { clientes, expedientes, rejillas, rejillasEmpresa, tipoDeVenta, validacionesComision } from "@/db/schema";
import type { ExpedienteDto } from "@/lib/dto";
import { normalizarMatricula } from "@/lib/rejilla/analizar";
import { apuntesPorExpediente } from "./apuntes";
import { aDto, leerFila, relacionesExpediente } from "./expedientes";
import { comprobarRejilla } from "./rejillas";

export async function obtenerExpediente(ej: Ejecutor, id: number): Promise<ExpedienteDto | null> {
  const e = await leerFila(ej, id);
  return e ? aDto(e) : null;
}

/**
 * Máximo de expedientes que se envían al navegador al abrir la lista (los más recientes). La lista filtra y pagina en el
 * cliente: con 100.000 expedientes serían ~130 MB de JSON, así que se recorta y se avisa en pantalla.
 */
export const LIMITE_LISTA_EXPEDIENTES = 20000;

export async function contarExpedientes(ej: Ejecutor): Promise<number> {
  const [{ n }] = await ej.select({ n: sql<number>`count(*)::int` }).from(expedientes).where(isNull(expedientes.eliminadoEn));
  return n;
}

export async function listarExpedientes(ej: Ejecutor, opciones: { limite?: number } = {}): Promise<ExpedienteDto[]> {
  const filas = await ej.query.expedientes.findMany({
    where: isNull(expedientes.eliminadoEn),
    orderBy: [desc(expedientes.idExpediente)],
    with: relacionesExpediente,
    limit: opciones.limite,
  });
  // «Comisionado»: lo que dice el Cotejo de pagos. Un coche cuenta como pagado si en alguna hoja guardada cuadra con la liquidación
  // (verde) o si el vendedor lo marcó como pagado a mano; «reclamado» si lo marcó como reclamado a la empresa.
  const porExpediente = new Map<number, { estado: "pagado" | "reclamado"; mes: string }>();
  const registrar = (id: number, estado: "pagado" | "reclamado", mes: string) => {
    const actual = porExpediente.get(id);
    // Gana «pagado» sobre «reclamado»; entre iguales, el mes más reciente
    if (!actual || (actual.estado === "reclamado" && estado === "pagado") || (actual.estado === estado && mes > actual.mes)) porExpediente.set(id, { estado, mes });
  };
  const manuales = await ej
    .select({ id: validacionesComision.idExpediente, mes: validacionesComision.mes, estado: validacionesComision.estado })
    .from(validacionesComision)
    .where(sql`${validacionesComision.estado} in ('pagado', 'reclamado')`);
  for (const v of manuales) registrar(v.id, v.estado as "pagado" | "reclamado", v.mes);
  const hojas = await ej.select({ idUsuario: rejillas.idUsuario, mes: rejillas.mes }).from(rejillas);
  for (const h of hojas) {
    const r = await comprobarRejilla(ej, h.idUsuario, h.mes).catch(() => null);
    for (const f of r?.filas ?? []) {
      if (f.idExpediente !== null && (f.validacion === "pagado" || f.validacion === "reclamado")) registrar(f.idExpediente, f.validacion, h.mes);
    }
  }
  // Rejillas escaneadas (antiguas o nuevas) que el vendedor ya ha validado: sus coches están comisionados ese mes
  const validadas = await ej.select({ idUsuario: rejillasEmpresa.idUsuario, mes: rejillasEmpresa.mes, lectura: rejillasEmpresa.lectura }).from(rejillasEmpresa).where(isNotNull(rejillasEmpresa.validadaEn));
  if (validadas.length) {
    // Marcado a mano como «no comisionado» (estado pendiente) manda sobre la rejilla
    const noComisionados = new Set(
      (await ej.select({ id: validacionesComision.idExpediente }).from(validacionesComision).where(eq(validacionesComision.estado, "pendiente"))).map((x) => x.id),
    );
    const porMatricula = new Map<string, number[]>();
    for (const f of filas) {
      const m = normalizarMatricula(f.matricula ?? "");
      if (!m || f.idUsuario === null) continue;
      const k = `${f.idUsuario}|${m}`;
      porMatricula.set(k, [...(porMatricula.get(k) ?? []), f.idExpediente]);
    }
    for (const v of validadas) {
      const coches = (v.lectura as { coches?: { matricula?: unknown }[] }).coches ?? [];
      for (const c of coches) {
        if (typeof c.matricula !== "string") continue;
        for (const id of porMatricula.get(`${v.idUsuario}|${normalizarMatricula(c.matricula)}`) ?? []) {
          if (!noComisionados.has(id) || manuales.some((x) => x.id === id && x.estado === "pagado")) registrar(id, "pagado", v.mes);
        }
      }
    }
  }
  const apuntes = await apuntesPorExpediente(ej);
  return filas.map((f) => ({ ...aDto(f), comisionado: porExpediente.get(f.idExpediente) ?? null, apuntes: apuntes.get(f.idExpediente) ?? [] }));
}

/** Expedientes de un cliente (para el modal «Expedientes de …»). */
export async function expedientesDeCliente(ej: Ejecutor, idCliente: number): Promise<ExpedienteDto[]> {
  const filas = await ej.query.expedientes.findMany({
    where: and(eq(expedientes.idCliente, idCliente), isNull(expedientes.eliminadoEn)),
    orderBy: [desc(expedientes.idExpediente)],
    with: relacionesExpediente,
  });
  return filas.map(aDto);
}

/** Conteos del panel principal sin cargar la tabla completa. */
export async function resumenPanel(ej: Ejecutor, mesIso?: string): Promise<{
  mesActual: number;
  total: number;
  clientes: number;
  porTipoVenta: { nombre: string; cantidad: number }[];
}> {
  // Un solo recorrido (solo de índice) da el total y el reparto por tipo de venta; el mes se acota por rango de fechas
  // para poder usar el índice de la fecha (con date_trunc sobre la columna recorría todos los expedientes).
  const cuentas = await ej
    .select({ id: expedientes.idTipoDeVenta, n: sql<number>`count(*)::int` })
    .from(expedientes)
    // Los deshabilitados no cuentan en el panel
    .where(and(isNull(expedientes.eliminadoEn), eq(expedientes.deshabilitado, false)))
    .groupBy(expedientes.idTipoDeVenta);
  const total = cuentas.reduce((suma, c) => suma + c.n, 0);
  // Mes a contar (AAAA-MM); sin indicar, el actual en Madrid
  const inicioMes = /^\d{4}-(0[1-9]|1[0-2])$/.test(mesIso ?? "")
    ? sql`${`${mesIso}-01`}::date`
    : sql`date_trunc('month', now() at time zone 'Europe/Madrid')::date`;
  const [{ mes }] = await ej
    .select({ mes: sql<number>`count(*)::int` })
    .from(expedientes)
    .where(
      and(
        isNull(expedientes.eliminadoEn),
        eq(expedientes.deshabilitado, false),
        sql`${expedientes.fechaExpediente} >= ${inicioMes}`,
        sql`${expedientes.fechaExpediente} < (${inicioMes} + interval '1 month')::date`,
      ),
    );
  const [{ nClientes }] = await ej.select({ nClientes: sql<number>`count(*)::int` }).from(clientes).where(isNull(clientes.eliminadoEn));
  const tipos = await ej.query.tipoDeVenta.findMany({
    where: isNull(tipoDeVenta.eliminadoEn),
    orderBy: (t, { asc }) => [asc(t.orden), asc(t.nombreTipoVenta)],
  });
  const mapa = new Map(cuentas.flatMap((c) => (c.id === null ? [] : [[c.id, c.n] as const])));
  return {
    mesActual: mes,
    total,
    clientes: nClientes,
    porTipoVenta: tipos.map((t) => ({ nombre: t.nombreTipoVenta, cantidad: mapa.get(t.idTipoDeVenta) ?? 0 })),
  };
}
