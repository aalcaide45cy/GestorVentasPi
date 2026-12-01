"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { nombreMes } from "@/lib/formato";

/** Suma (o resta) meses a un AAAA-MM. */
function desplazarMes(mes: string, delta: number): string {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(a, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const estiloBoton = { padding: "3px 10px", fontSize: "0.85rem" } as const;

/** Elige el mes que enseñan las métricas del Dashboard: flechas, lista de meses o «Mes actual». Cambia sin recargar la página. */
export default function SelectorMesDashboard({ mes, actual }: { mes: string; actual: string }) {
  const router = useRouter();
  const [cambiando, empezar] = useTransition();
  const ir = (nuevo: string) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(nuevo)) return;
    empezar(() => router.push(nuevo === actual ? "/dashboard" : `/dashboard?mes=${nuevo}`, { scroll: false }));
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", opacity: cambiando ? 0.6 : 1 }} aria-busy={cambiando}>
      <button type="button" className="btn btn-secondary" style={estiloBoton} onClick={() => ir(desplazarMes(mes, -1))} aria-label="Mes anterior" title="Mes anterior">
        ◀
      </button>
      <strong style={{ minWidth: "130px", textAlign: "center" }}>{nombreMes(mes)}</strong>
      <button type="button" className="btn btn-secondary" style={estiloBoton} onClick={() => ir(desplazarMes(mes, 1))} aria-label="Mes siguiente" title="Mes siguiente">
        ▶
      </button>
      <input type="month" className="form-input" value={mes} onChange={(e) => ir(e.target.value)} aria-label="Elegir mes" style={{ width: "auto" }} />
      {mes !== actual && (
        <button type="button" className="btn btn-primary" style={estiloBoton} onClick={() => ir(actual)}>
          Mes actual
        </button>
      )}
      {cambiando && <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Cargando…</span>}
    </div>
  );
}
