"use client";

import { useMemo, useState } from "react";
import Modal from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { cambiarSobre, useCorreoEnviado } from "@/lib/correo-enviados";
import type { ExpedienteDto } from "@/lib/dto";
import { usePreferencia } from "@/lib/preferencias";
import { CAMPO_WHATSAPP_TIEMPOS, CLAVE_TIEMPOS_PLANTILLA, PLANTILLA_TIEMPOS, enlaceWhatsapp, extraerFechasPedido, numeroWhatsapp, redactarTiempos } from "@/lib/whatsapp";

/**
 * WhatsApp al cliente con los tiempos de entrega: se pega el texto del pedido (Intranet), se sacan las dos fechas y se rellena el mensaje.
 * El texto pegado solo sirve para rellenar el mensaje: no se guarda. Se puede retocar todo y se abre WhatsApp con el texto escrito.
 */
export default function ModalWhatsappTiempos({ exp, alCerrar }: { exp: ExpedienteDto; alCerrar: () => void }) {
  const { mostrar } = useToast();
  const [plantilla] = usePreferencia(CLAVE_TIEMPOS_PLANTILLA);
  const [pegado, setPegado] = useState("");
  // Fechas escritas a mano; mientras sean null se usan las sacadas del texto pegado
  const [desdeMano, setDesdeMano] = useState<string | null>(null);
  const [hastaMano, setHastaMano] = useState<string | null>(null);
  const [retocado, setRetocado] = useState<string | null>(null);
  const enVerde = !!useCorreoEnviado(CAMPO_WHATSAPP_TIEMPOS, exp.id_expediente, true);
  const sacadas = useMemo(() => extraerFechasPedido(pegado), [pegado]);
  const desde = desdeMano ?? sacadas.desde;
  const hasta = hastaMano ?? sacadas.hasta;
  const redactado = redactarTiempos(plantilla?.trim() ? plantilla : PLANTILLA_TIEMPOS, { cliente: exp.cliente?.nombre ?? "", desde, hasta });
  const texto = retocado ?? redactado.texto;
  const telefono = exp.cliente?.telefonos[0]?.telefono ?? "";
  const numero = numeroWhatsapp(telefono);

  const cambiar = async (verde: boolean) => {
    try {
      await cambiarSobre(CAMPO_WHATSAPP_TIEMPOS, exp.id_expediente, verde);
    } catch (e) {
      mostrar(e instanceof Error ? e.message : "No se pudo cambiar el color del botón", "error");
    }
  };
  const abrir = () => {
    window.open(enlaceWhatsapp(numero, texto), "_blank", "noopener,noreferrer");
    void cambiar(true);
    alCerrar();
  };

  return (
    <Modal
      titulo="WhatsApp: tiempos de entrega"
      ancho="min(calc(96 * var(--uvw)), 680px)"
      pie={
        <>
          {enVerde && (
            <button type="button" className="btn btn-secondary" onClick={() => void cambiar(false).then(alCerrar)} title="Devuelve el botón a azul (como si no se hubiera enviado)">
              🔵 Volver a azul
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={alCerrar}>
            Cancelar
          </button>
          <button type="button" className="btn btn-primary" onClick={abrir} disabled={!numero || !texto.trim()}>
            💬 Abrir WhatsApp
          </button>
        </>
      }
    >
      <div style={{ fontSize: "0.9rem" }}>
        Para: <b>{exp.cliente?.nombre ?? "Sin cliente"}</b> · {telefono || "sin teléfono"}
      </div>
      {!numero && <div style={{ color: "var(--danger)", fontSize: "0.88rem" }}>⚠️ El cliente no tiene un móvil válido: ponlo en su ficha.</div>}
      <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "0.9rem", fontWeight: 600 }}>
        Pega aquí el texto del pedido (Intranet)
        <textarea
          className="form-input"
          rows={5}
          value={pegado}
          onChange={(e) => {
            setPegado(e.target.value);
            setDesdeMano(null);
            setHastaMano(null);
            setRetocado(null);
          }}
          placeholder="Pega el texto completo de la pantalla del pedido; de él se sacan las fechas."
          aria-label="Texto del pedido"
          style={{ resize: "vertical", fontSize: "0.85rem", fontWeight: 400 }}
        />
      </label>
      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "center", fontSize: "0.9rem" }}>
        Entre el
        <input className="form-input" value={desde} onChange={(e) => { setDesdeMano(e.target.value); setRetocado(null); }} placeholder="dd/mm/aaaa" aria-label="Fecha desde" style={{ width: "130px" }} />
        y el
        <input className="form-input" value={hasta} onChange={(e) => { setHastaMano(e.target.value); setRetocado(null); }} placeholder="dd/mm/aaaa" aria-label="Fecha hasta" style={{ width: "130px" }} />
        <span style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>Salen del texto pegado; las puedes corregir a mano.</span>
      </div>
      {pegado.trim() && (!sacadas.desde || !sacadas.hasta) && (
        <div style={{ color: "var(--warning)", fontSize: "0.88rem" }}>⚠️ No he encontrado {!sacadas.desde && !sacadas.hasta ? "ninguna de las dos fechas" : !sacadas.desde ? "la fecha «desde»" : "la fecha «hasta»"} en el texto: escríbela a mano.</div>
      )}
      {redactado.faltan.length > 0 && retocado === null && <div style={{ color: "var(--warning)", fontSize: "0.88rem" }}>⚠️ Falta: {redactado.faltan.join(", ")}.</div>}
      <textarea className="form-input" rows={8} value={texto} onChange={(e) => setRetocado(e.target.value)} aria-label="Mensaje de WhatsApp" style={{ resize: "vertical", fontSize: "0.9rem", lineHeight: 1.45 }} />
    </Modal>
  );
}
