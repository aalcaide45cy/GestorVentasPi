"use client";

import { useState } from "react";
import AjustesSeguroWhatsapp from "@/components/admin/AjustesSeguroWhatsapp";
import { Plegable } from "@/components/admin/estructura";
import Modal from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { usePreferencia } from "@/lib/preferencias";
import { MARGEN_RETRASO_POR_DEFECTO } from "@/lib/whatsapp";
import { CLAVE_MARGEN_RETRASO, USOS_WA, idNuevoWa, leerMargenRetraso, plantillasDeOrigen, usePlantillasWa, type PlantillaWa } from "@/lib/whatsapp-plantillas";

const estiloBoton = { padding: "3px 10px", fontSize: "0.82rem" } as const;

/** Pestaña «WhatsApp» de Correo: las plantillas de los mensajes de WhatsApp de la lista de expedientes (crear, editar, duplicar, quitar). */
export default function PanelWhatsapp() {
  const { mostrar, confirmar } = useToast();
  const [lista, guardarLista] = usePlantillasWa();
  const [b, setB] = useState<PlantillaWa | null>(null);
  // Plantillas con el texto completo a la vista
  const [abiertas, setAbiertas] = useState<string[]>([]);
  const alternar = (id: string) => setAbiertas((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]));
  const [margenGuardado, guardarMargen] = usePreferencia(CLAVE_MARGEN_RETRASO);
  const [margenEscrito, setMargenEscrito] = useState<string | null>(null);
  const margen = leerMargenRetraso(margenGuardado);
  const uso = b ? USOS_WA.find((u) => u.id === b.uso) : undefined;

  const guardar = () => {
    if (!b) return;
    if (!b.nombre.trim() || !b.texto.trim()) return mostrar("Pon un nombre y un texto.", "aviso");
    const nueva = { ...b, nombre: b.nombre.trim() };
    guardarLista(lista.some((p) => p.id === nueva.id) ? lista.map((p) => (p.id === nueva.id ? nueva : p)) : [...lista, nueva]);
    setB(null);
    mostrar("Plantilla guardada.");
  };
  const quitar = async (p: PlantillaWa) => {
    if (!(await confirmar({ titulo: "Quitar la plantilla", texto: `¿Quitar «${p.nombre}»?`, aceptar: "Quitar", peligro: true }))) return;
    guardarLista(lista.filter((x) => x.id !== p.id));
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem", margin: 0 }}>
        Textos de los WhatsApp que preparan los botones de la lista de expedientes. El envío siempre lo pulsas tú en WhatsApp. Cada plantilla es para un botón; si hay
        varias del mismo botón, al pulsarlo se propone la que toca y puedes cambiar de una a otra.
      </p>
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        {USOS_WA.map((u) => (
          <button key={u.id} type="button" className="btn btn-primary" onClick={() => setB({ id: idNuevoWa(), nombre: "", uso: u.id, condicion: "siempre", texto: "" })}>
            ＋ Nueva para {u.nombre}
          </button>
        ))}
      </div>

      {USOS_WA.map((u) => {
        const delUso = lista.filter((p) => p.uso === u.id);
        return (
          <Plegable key={u.id} id={`wa-plantillas-${u.id}`} titulo={u.nombre} resumen={`${delUso.length} ${delUso.length === 1 ? "plantilla" : "plantillas"}`}>
            {delUso.length === 0 && <span style={{ color: "var(--text-muted)", fontSize: "0.88rem" }}>Sin plantillas: el botón no podrá preparar el mensaje.</span>}
            {delUso.map((p) => {
              const abierta = abiertas.includes(p.id);
              return (
                <div key={p.id} className="glass-panel" style={{ padding: "10px 14px", display: "flex", flexDirection: "column", gap: "8px" }}>
                  <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
                    <button type="button" onClick={() => alternar(p.id)} aria-expanded={abierta} title={abierta ? "Contraer el texto" : "Ver el texto completo"} style={{ all: "unset", cursor: "pointer", display: "flex", gap: "8px", alignItems: "center", flex: 1, minWidth: "220px" }}>
                      <span aria-hidden="true" style={{ width: "1em", color: "var(--text-secondary)" }}>
                        {abierta ? "▾" : "▸"}
                      </span>
                      <span style={{ minWidth: 0 }}>
                        <strong>{p.nombre}</strong>
                        {p.uso === "tiempos" && (
                          <span style={{ marginLeft: "8px", fontSize: "0.75rem", fontWeight: 700, color: p.condicion === "retraso" ? "var(--warning)" : "var(--text-muted)" }}>
                            {p.condicion === "retraso" ? "⚠️ cuando hay riesgo de retraso" : "normal"}
                          </span>
                        )}
                        {!abierta && <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "640px" }}>{p.texto.replace(/\s+/g, " ")}</div>}
                      </span>
                    </button>
                    <button type="button" className="btn btn-secondary" style={estiloBoton} title="Abre una copia para que la cambies y la guardes con otro nombre" onClick={() => setB({ ...p, id: idNuevoWa(), nombre: `${p.nombre} (copia)`.slice(0, 80) })}>
                      📄 Duplicar
                    </button>
                    <button type="button" className="btn btn-secondary" style={estiloBoton} onClick={() => setB({ ...p })}>
                      ✏️ Editar
                    </button>
                    <button type="button" className="btn btn-secondary" style={estiloBoton} onClick={() => void quitar(p)} aria-label={`Quitar ${p.nombre}`}>
                      🗑️
                    </button>
                  </div>
                  {abierta && <div style={{ whiteSpace: "pre-wrap", fontSize: "0.88rem", lineHeight: 1.45, color: "var(--text-secondary)", paddingLeft: "22px" }}>{p.texto}</div>}
                </div>
              );
            })}
          </Plegable>
        );
      })}

      <Plegable id="wa-regla-retraso" titulo="⚠️ Cuándo se propone el mensaje de retrasos" resumen={`margen de ${margen} días`}>
        <span style={{ fontSize: "0.85rem", color: "var(--text-secondary)" }}>
          Al pegar el texto del pedido se compara el final del rango («hasta») con la «Fecha de entrega cliente acordada». Si el «hasta» pasa de esa fecha o llega a menos
          de estos días, se propone la plantilla «cuando hay riesgo de retraso».
        </span>
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <input
            className="form-input"
            type="number"
            min={0}
            max={365}
            value={margenEscrito ?? String(margen)}
            onChange={(e) => setMargenEscrito(e.target.value)}
            aria-label="Días de margen"
            style={{ width: "90px" }}
          />
          días (por defecto {MARGEN_RETRASO_POR_DEFECTO})
          <button
            type="button"
            className="btn btn-primary"
            style={estiloBoton}
            disabled={margenEscrito === null}
            onClick={() => {
              const n = Number(margenEscrito);
              if (!Number.isInteger(n) || n < 0 || n > 365) return mostrar("Pon un número de días entre 0 y 365.", "aviso");
              guardarMargen(String(n));
              setMargenEscrito(null);
              mostrar("Guardado.");
            }}
          >
            Guardar
          </button>
        </div>
      </Plegable>

      <Plegable id="wa-seguro" titulo="🛡️ WhatsApp al compañero de los seguros" abiertoPorDefecto={false}>
        <AjustesSeguroWhatsapp />
      </Plegable>
      <div>
        <button
          type="button"
          className="btn btn-secondary"
          style={estiloBoton}
          onClick={async () => {
            if (!(await confirmar({ titulo: "Volver a las de origen", texto: "Se pierden los cambios hechos en estas plantillas y vuelven las tres de origen.", aceptar: "Volver", peligro: true }))) return;
            guardarLista(plantillasDeOrigen(null));
          }}
        >
          Volver a las plantillas de origen
        </button>
      </div>

      {b && (
        <Modal
          titulo={lista.some((p) => p.id === b.id) ? "Editar la plantilla" : "Nueva plantilla"}
          ancho="min(calc(96 * var(--uvw)), 720px)"
          pie={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setB(null)}>
                Cancelar
              </button>
              <button type="button" className="btn btn-primary" onClick={guardar}>
                Guardar
              </button>
            </>
          }
        >
          <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            Nombre de la plantilla
            <input className="form-input" value={b.nombre} onChange={(e) => setB({ ...b, nombre: e.target.value })} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            Para qué botón es
            <select className="form-input" value={b.uso} onChange={(e) => setB({ ...b, uso: e.target.value as PlantillaWa["uso"] })}>
              {USOS_WA.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nombre}
                </option>
              ))}
            </select>
          </label>
          {b.uso === "tiempos" && (
            <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              Cuándo se propone
              <select className="form-input" value={b.condicion} onChange={(e) => setB({ ...b, condicion: e.target.value as PlantillaWa["condicion"] })}>
                <option value="siempre">Normal (cuando no hay riesgo de retraso)</option>
                <option value="retraso">Cuando hay riesgo de retraso</option>
              </select>
            </label>
          )}
          <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{uso?.ayuda}</span>
          <textarea className="form-input" rows={12} value={b.texto} onChange={(e) => setB({ ...b, texto: e.target.value })} aria-label="Texto de la plantilla" style={{ resize: "vertical", lineHeight: 1.45 }} />
        </Modal>
      )}
    </div>
  );
}
