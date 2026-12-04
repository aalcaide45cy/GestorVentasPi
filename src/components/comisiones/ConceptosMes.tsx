"use client";

import { useState } from "react";
import { useToast } from "@/components/Toast";
import { ETIQUETAS_CONCEPTO_MES, TIPOS_CONCEPTO_MES, type TipoConceptoMes } from "@/lib/comisiones/tipos";
import { aCentesimas, deCentesimas, euros, nombreMes } from "@/lib/formato";
import type { ConceptoMesDto } from "@/lib/servicios/conceptos-mes";
import { llamar, textoError } from "./api";
import { useCarga } from "./useCarga";

interface Borrador {
  tipo: TipoConceptoMes;
  concepto: string;
  importe: string;
}

const vacio: Borrador = { tipo: "servicios", concepto: "", importe: "" };

/**
 * Conceptos del mes que la rejilla de la empresa paga aparte de los coches: venta de servicios, calidad del mes,
 * regularización del mes anterior y otros ajustes. Se apuntan a mano y suman (o restan) al neto.
 */
export default function ConceptosMes({ usuario, mes }: { usuario: number; mes: string }) {
  const { mostrar, confirmar } = useToast();
  const base = `/api/comisiones/conceptos-mes?usuario=${usuario}&mes=${mes}`;
  const { datos: lista, recargar } = useCarga<ConceptoMesDto[]>(base, []);
  const [nuevo, setNuevo] = useState<Borrador>(vacio);
  const [editando, setEditando] = useState<{ id: number; b: Borrador } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const cuerpo = (b: Borrador): { mes: string; tipo: TipoConceptoMes; concepto: string; importe: number } | null => {
    const importe = aCentesimas(b.importe);
    if (importe === null) {
      mostrar("Escribe el importe en euros (por ejemplo 220 o -15,50)", "error");
      return null;
    }
    return { mes, tipo: b.tipo, concepto: b.concepto.trim(), importe };
  };

  const ejecutar = async (accion: () => Promise<unknown>, ok: string) => {
    setOcupado(true);
    try {
      await accion();
      mostrar(ok, "exito");
      recargar();
    } catch (e) {
      mostrar(textoError(e), "error");
    } finally {
      setOcupado(false);
    }
  };

  const anadir = () => {
    const c = cuerpo(nuevo);
    if (!c) return;
    void ejecutar(async () => {
      await llamar(`/api/comisiones/conceptos-mes?usuario=${usuario}`, { method: "POST", cuerpo: c });
      setNuevo(vacio);
    }, "Concepto añadido y liquidación recalculada");
  };

  const guardar = () => {
    if (!editando) return;
    const c = cuerpo(editando.b);
    if (!c) return;
    void ejecutar(async () => {
      await llamar(`/api/comisiones/conceptos-mes?usuario=${usuario}&id=${editando.id}`, { method: "PUT", cuerpo: c });
      setEditando(null);
    }, "Concepto guardado y liquidación recalculada");
  };

  const borrar = async (c: ConceptoMesDto) => {
    const si = await confirmar({ peligro: true, texto: `¿Borrar «${ETIQUETAS_CONCEPTO_MES[c.tipo]}${c.concepto ? ` · ${c.concepto}` : ""}» (${euros(c.importe)})? La liquidación de ${nombreMes(mes)} se recalcula.` });
    if (!si) return;
    void ejecutar(() => llamar(`/api/comisiones/conceptos-mes?usuario=${usuario}&id=${c.id}`, { method: "DELETE" }), "Concepto borrado y liquidación recalculada");
  };

  const total = lista.reduce((s, c) => s + c.importe, 0);

  const campos = (b: Borrador, cambiar: (b: Borrador) => void) => (
    <>
      <select className="form-input" value={b.tipo} onChange={(e) => cambiar({ ...b, tipo: e.target.value as TipoConceptoMes })} aria-label="Tipo de concepto" style={{ width: "auto" }}>
        {TIPOS_CONCEPTO_MES.map((t) => (
          <option key={t} value={t}>
            {ETIQUETAS_CONCEPTO_MES[t]}
          </option>
        ))}
      </select>
      <input className="form-input" value={b.concepto} onChange={(e) => cambiar({ ...b, concepto: e.target.value })} placeholder="Detalle (opcional), p. ej. penetración 140 %" aria-label="Detalle" style={{ flex: "1 1 200px", minWidth: 0 }} />
      <input className="form-input" value={b.importe} onChange={(e) => cambiar({ ...b, importe: e.target.value })} placeholder="Importe €" aria-label="Importe en euros" inputMode="decimal" style={{ width: "110px", textAlign: "right" }} />
    </>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      <h5 style={{ margin: 0 }}>🧾 Conceptos del mes (servicios, calidad, regularización, otros ajustes)</h5>
      <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--text-secondary)" }}>
        Lo que la rejilla de la empresa paga aparte de los coches. Apúntalo tal como viene en la hoja: suma al neto (en negativo, resta).
      </p>
      {lista.length === 0 && <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--text-secondary)" }}>No hay conceptos apuntados en {nombreMes(mes)}.</p>}
      {lista.map((c) =>
        editando?.id === c.id ? (
          <div key={c.id} style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
            {campos(editando.b, (b) => setEditando({ id: c.id, b }))}
            <button type="button" className="btn btn-primary" onClick={guardar} disabled={ocupado}>
              Guardar
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setEditando(null)} disabled={ocupado}>
              Cancelar
            </button>
          </div>
        ) : (
          <div key={c.id} style={{ display: "flex", gap: "8px", alignItems: "center", padding: "6px 10px", border: "1px solid var(--border-light)", borderRadius: "var(--radius-sm)" }}>
            <b style={{ whiteSpace: "nowrap" }}>{ETIQUETAS_CONCEPTO_MES[c.tipo]}</b>
            <span style={{ flex: 1, color: "var(--text-secondary)", fontSize: "0.88rem", minWidth: 0 }}>{c.concepto}</span>
            <b style={{ color: c.importe < 0 ? "var(--danger)" : undefined }}>{euros(c.importe)}</b>
            <button type="button" className="btn btn-secondary" onClick={() => setEditando({ id: c.id, b: { tipo: c.tipo, concepto: c.concepto, importe: deCentesimas(c.importe) } })} disabled={ocupado} title="Cambiar">
              ✏️
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void borrar(c)} disabled={ocupado} title="Borrar">
              🗑️
            </button>
          </div>
        ),
      )}
      {lista.length > 0 && (
        <div style={{ textAlign: "right", fontSize: "0.9rem" }}>
          Total conceptos del mes: <b>{euros(total)}</b>
        </div>
      )}
      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
        {campos(nuevo, setNuevo)}
        <button type="button" className="btn btn-primary" onClick={anadir} disabled={ocupado || !nuevo.importe.trim()}>
          ➕ Añadir
        </button>
      </div>
    </div>
  );
}
