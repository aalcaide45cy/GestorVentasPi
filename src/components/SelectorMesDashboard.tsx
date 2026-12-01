"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { usePreferencia } from "@/lib/preferencias";
import { nombreMes } from "@/lib/formato";

const MES_VALIDO = /^\d{4}-(0[1-9]|1[0-2])$/;

/** El mes que se está viendo en el Dashboard se recuerda en este navegador (y viaja entre equipos, prefijo «exp-»). */
export const CLAVE_DASH_MES = "exp-dashboard-mes";

/** Suma (o resta) meses a un AAAA-MM. */
function desplazarMes(mes: string, delta: number): string {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(a, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const estiloBoton = { padding: "3px 10px", fontSize: "0.85rem" } as const;

/**
 * Elige el mes que enseñan las métricas del Dashboard: flechas, lista de meses y botón «Actual». Cambia sin recargar la página y se acuerda del
 * último mes elegido al volver de otra pestaña. Si no es el mes en curso, lo avisa y rodea las tarjetas con un recuadro punteado.
 */
export default function SelectorMesDashboard({ mes, actual, children }: { mes: string; actual: string; children: ReactNode }) {
  const router = useRouter();
  const [cambiando, empezar] = useTransition();
  const [guardado, guardar] = usePreferencia(CLAVE_DASH_MES);
  const esActual = mes === actual;
  const ir = (nuevo: string) => {
    if (!MES_VALIDO.test(nuevo)) return;
    guardar(nuevo);
    empezar(() => router.push(nuevo === actual ? "/dashboard" : `/dashboard?mes=${nuevo}`, { scroll: false }));
  };
  // Al volver al Dashboard desde otra pestaña, recupera el último mes que se estaba viendo
  useEffect(() => {
    if (guardado && MES_VALIDO.test(guardado) && guardado !== mes && guardado !== actual)
      empezar(() => router.replace(`/dashboard?mes=${guardado}`, { scroll: false }));
    // Solo al entrar: después manda lo que se pulsa
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px", opacity: cambiando ? 0.6 : 1 }} aria-busy={cambiando}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        <button type="button" className="btn btn-secondary" style={estiloBoton} onClick={() => ir(desplazarMes(mes, -1))} aria-label="Mes anterior" title="Mes anterior">
          ◀
        </button>
        <strong style={{ minWidth: "130px", textAlign: "center" }}>{nombreMes(mes)}</strong>
        <button type="button" className="btn btn-secondary" style={estiloBoton} onClick={() => ir(desplazarMes(mes, 1))} aria-label="Mes siguiente" title="Mes siguiente">
          ▶
        </button>
        <input type="month" className="form-input" value={mes} onChange={(e) => ir(e.target.value)} aria-label="Elegir mes" style={{ width: "auto" }} />
        <button type="button" className={esActual ? "btn btn-secondary" : "btn btn-primary"} style={estiloBoton} onClick={() => ir(actual)} disabled={esActual} title="Vuelve al mes en curso">
          Actual
        </button>
        {esActual ? (
          <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--success)", border: "1px solid var(--success)", borderRadius: "999px", padding: "2px 10px" }} title="Estás viendo el mes en curso">
            📅 {nombreMes(mes)} · mes actual
          </span>
        ) : (
          <span style={{ fontSize: "0.82rem", fontWeight: 800, color: "#1a1a1a", background: "var(--warning)", borderRadius: "999px", padding: "3px 12px" }} title={`Los datos de abajo son de ${nombreMes(mes)}, no del mes en curso`}>
            ⚠️ Estás viendo otro mes: {nombreMes(mes)}
          </span>
        )}
        {!esActual && (
          <button type="button" className="btn btn-secondary" style={{ padding: "2px 10px", fontSize: "0.75rem" }} onClick={() => ir(actual)} title="Vuelve al mes en curso">
            Volver a {nombreMes(actual)}
          </button>
        )}
        {cambiando && <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Cargando…</span>}
      </div>
      <div style={esActual ? undefined : { outline: "2px dashed var(--warning)", outlineOffset: "6px", borderRadius: "var(--radius-md)", margin: "6px" }}>{children}</div>
    </div>
  );
}
