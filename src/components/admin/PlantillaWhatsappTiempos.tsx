"use client";

import { useState } from "react";
import { useToast } from "@/components/Toast";
import { usePreferencia } from "@/lib/preferencias";
import { CLAVE_TIEMPOS_PLANTILLA, PLANTILLA_TIEMPOS } from "@/lib/whatsapp";

/** El texto del WhatsApp de tiempos de entrega (botón del coche 🚗 de la fecha de expediente). Vacío = el texto de origen. */
export default function PlantillaWhatsappTiempos() {
  const { mostrar } = useToast();
  const [guardada, guardar] = usePreferencia(CLAVE_TIEMPOS_PLANTILLA);
  const [borrador, setBorrador] = useState<string | null>(null);
  const texto = borrador ?? (guardada?.trim() ? guardada : PLANTILLA_TIEMPOS);
  return (
    <div className="glass-panel" style={{ padding: "24px", display: "flex", flexDirection: "column", gap: "14px", borderLeft: "3px solid var(--primary)" }}>
      <div>
        <h4 style={{ fontSize: "1rem", fontWeight: 700, margin: "0 0 6px 0", color: "var(--text-primary)" }}>🚗 WhatsApp de tiempos de entrega</h4>
        <p style={{ color: "var(--text-secondary)", fontSize: "0.85rem", margin: 0, lineHeight: "1.5" }}>
          Botón del coche en la fecha de expediente. Se rellenan solos: <code>{"{cliente}"}</code>, <code>{"{desde}"}</code> (la «Fecha Probable Disponibilidad» del texto del pedido) y <code>{"{hasta}"}</code> (el primer «max» del texto). Al pulsar el botón se pega el texto del pedido y se sacan las fechas.
        </p>
      </div>
      <textarea className="form-input" rows={6} value={texto} onChange={(e) => setBorrador(e.target.value)} aria-label="Texto del WhatsApp de tiempos de entrega" style={{ resize: "vertical", lineHeight: 1.45 }} />
      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn btn-primary"
          disabled={borrador === null}
          onClick={() => {
            guardar(texto === PLANTILLA_TIEMPOS ? "" : texto);
            setBorrador(null);
            mostrar("Guardado.");
          }}
        >
          Guardar texto
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            guardar("");
            setBorrador(null);
            mostrar("Texto de origen restablecido.");
          }}
        >
          Restablecer el texto de origen
        </button>
      </div>
    </div>
  );
}
