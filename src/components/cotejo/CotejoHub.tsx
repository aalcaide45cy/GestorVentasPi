"use client";

import CotejoCobros from "@/components/comisiones/CotejoCobros";
import ValidacionRejilla from "@/components/comisiones/ValidacionRejilla";
import type { CatalogosComisiones } from "@/components/comisiones/tipos";
import type { ExpedienteDto } from "@/lib/dto";
import { usePreferencia } from "@/lib/preferencias";
import { useMemo } from "react";
import { useCarga } from "@/components/comisiones/useCarga";
import { esAnulado } from "@/lib/anulados";
import { resumenCobros } from "@/lib/cotejo-pagos";
import type { DatosCotejo } from "@/lib/servicios/cotejo";
import CotejoPagos from "./CotejoPagos";
import PendientesDeCobro from "./PendientesDeCobro";
import HistoricoRejillas from "./HistoricoRejillas";
import MisRejillas from "./MisRejillas";
import ValidarRejillaEmpresa from "./ValidarRejillaEmpresa";

interface Props {
  expedientes: ExpedienteDto[];
  vendedores: { id: number; nombre: string }[];
  esAdministrador: boolean;
  /** Vendedores con su tipo (para la validación y el control de cobros). */
  catalogo: CatalogosComisiones;
  idUsuario: number;
}

const PESTANAS = [
  { id: "validar", icono: "🧾", titulo: "Validar rejilla", ayuda: "Sube aquí la rejilla escaneada, la antigua («Resultado PROPIO») o la nueva (desde octubre de 2026): la app reconoce cuál es, la lee, la cruza con tu liquidación y te enseña la hoja al lado. Revisas lo que no cuadra y, cuando esté bien, la validas: solo entonces sus coches cuentan como cobrados." },
  { id: "pendientes", icono: "🔴", titulo: "Pendientes de cobro", ayuda: "Qué coches siguen sin cobrar. Un coche está cobrado cuando su matrícula sale en alguna rejilla guardada. Aquí puedes marcar «No se cobra» los que nunca van a venir." },
  { id: "mes", icono: "📅", titulo: "Mi mes", ayuda: "Elige un mes: ves sus coches, subes la rejilla de la empresa (PDF o foto) y la app te dice cuáles te han pagado, todo en la misma vista. También puedes marcarlos a mano con la hoja delante." },
  { id: "historico", icono: "📚", titulo: "Histórico", ayuda: "Todas las matrículas de tus expedientes frente a todas las leídas de las rejillas guardadas, con un color por fila: lo que coincide, lo que no figura en ninguna rejilla y lo que está en una rejilla sin expediente." },
  { id: "importes", icono: "✅", titulo: "Importes (rejilla antigua)", ayuda: "Solo para las rejillas antiguas (hasta septiembre de 2026); la del formato nuevo se valida en «Validar rejilla». Cruza la hoja de la empresa con tu liquidación de un mes, por matrícula e importe: faltan, sobran, distintos o duplicados." },
  { id: "rejillas", icono: "📁", titulo: "Mis rejillas", ayuda: "Las rejillas antiguas que has guardado, por mes (las del formato nuevo están en «Validar rejilla»): para verlas, buscar en ellas, ordenarlas y cambiarles el mes." },
  { id: "nomina", icono: "💶", titulo: "Mi nómina", ayuda: "Compara tu nómina con la liquidación, concepto a concepto: marca cada uno cuando lo veas cobrado." },
] as const;

type IdPestana = (typeof PESTANAS)[number]["id"];

/**
 * Todo el cotejo en un solo sitio: validar la rejilla del formato nuevo (lo primero), los coches pendientes de cobro, el mes, el histórico de
 * matrículas, los importes de las rejillas antiguas, las rejillas guardadas y la comparación con la nómina.
 */
export default function CotejoHub({ expedientes, vendedores, esAdministrador, catalogo, idUsuario }: Props) {
  const [guardada, guardar] = usePreferencia("cotejo-pestana");
  // «pago» era la pestaña de subir la rejilla, que ahora está dentro de «Mi mes»
  const activa: IdPestana = PESTANAS.some((p) => p.id === guardada) ? (guardada as IdPestana) : "validar";
  const pestana = PESTANAS.find((p) => p.id === activa) ?? PESTANAS[0];
  const cat = esAdministrador ? catalogo : { ...catalogo, vendedores: catalogo.vendedores.filter((v) => v.id === idUsuario) };
  const inicial = cat.vendedores[0]?.id ?? idUsuario;
  // Contador de la pestaña: los coches sin cobrar de quien tiene la sesión abierta
  const { datos: propios } = useCarga<DatosCotejo>(`/api/cotejo?usuario=${idUsuario}`, { coches: [], pagos: [], rejillas: [] });
  const nPendientes = useMemo(() => resumenCobros(propios.coches, propios.pagos, esAnulado).pendientes.length, [propios]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }} role="tablist">
        {PESTANAS.map((p) => {
          const seleccionada = p.id === activa;
          return (
            <button key={p.id} type="button" role="tab" aria-selected={seleccionada} className={seleccionada ? "btn btn-primary" : "btn btn-secondary"} onClick={() => guardar(p.id)} title={p.ayuda}>
              {p.icono} {p.titulo}
              {p.id === "pendientes" && <b style={{ marginLeft: "6px", padding: "0 7px", borderRadius: "999px", background: nPendientes > 0 ? "#ef4444" : "#22c55e", color: "#fff" }}>{nPendientes}</b>}
            </button>
          );
        })}
      </div>
      <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: "0.85rem" }}>{pestana.ayuda}</p>

      {activa === "pendientes" && <PendientesDeCobro vendedores={vendedores} idUsuarioActual={idUsuario} esAdministrador={esAdministrador} />}
      {activa === "mes" && <CotejoPagos expedientes={expedientes} vendedores={vendedores} idUsuarioActual={idUsuario} esAdministrador={esAdministrador} irAValidar={() => guardar("validar")} />}
      {activa === "historico" && <HistoricoRejillas vendedores={vendedores} idUsuarioActual={idUsuario} esAdministrador={esAdministrador} />}
      {activa === "validar" && <ValidarRejillaEmpresa vendedores={vendedores} idUsuarioActual={idUsuario} esAdministrador={esAdministrador} />}
      {activa === "importes" && <ValidacionRejilla cat={cat} usuarioInicial={inicial} esAdmin={esAdministrador} />}
      {activa === "rejillas" && <MisRejillas esAdministrador={esAdministrador} />}
      {activa === "nomina" && <CotejoCobros cat={cat} usuarioInicial={inicial} esAdmin={esAdministrador} />}
    </div>
  );
}
