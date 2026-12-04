"use client";

import { useMemo, useState } from "react";
import Modal from "@/components/Modal";
import AvisoYaEnviado, { fechaHoraEnvio } from "@/components/correo/AvisoYaEnviado";
import { useToast } from "@/components/Toast";
import { cambiarSobre, useCorreoEnviado } from "@/lib/correo-enviados";
import type { ExpedienteDto } from "@/lib/dto";
import { usePreferencia } from "@/lib/preferencias";
import { CLAVE_MARGEN_RETRASO, leerMargenRetraso, plantillaPropuesta, usePlantillasWa } from "@/lib/whatsapp-plantillas";
import { CAMPO_WHATSAPP_TIEMPOS, PLANTILLA_TIEMPOS, contrastarBastidor, enlaceWhatsapp, evaluarRetraso, extraerFechasPedido, numeroWhatsapp, redactarTiempos } from "@/lib/whatsapp";

/**
 * WhatsApp al cliente con los tiempos de entrega: se pega el texto del pedido (Intranet), se sacan las dos fechas y se rellena el mensaje.
 * El texto pegado solo sirve para rellenar el mensaje: no se guarda. Se puede retocar todo y se abre WhatsApp con el texto escrito.
 */
export default function ModalWhatsappTiempos({ exp, alCerrar }: { exp: ExpedienteDto; alCerrar: () => void }) {
  const { mostrar, confirmar } = useToast();
  const [plantillas] = usePlantillasWa();
  const [margenGuardado] = usePreferencia(CLAVE_MARGEN_RETRASO);
  const margen = leerMargenRetraso(margenGuardado);
  // Plantilla elegida a mano; mientras sea null se propone la que toca según el riesgo de retraso
  const [elegida, setElegida] = useState<string | null>(null);
  const [acordadaMano, setAcordadaMano] = useState<string | null>(null);
  const [pegado, setPegado] = useState("");
  // Fechas escritas a mano; mientras sean null se usan las sacadas del texto pegado
  const [desdeMano, setDesdeMano] = useState<string | null>(null);
  const [hastaMano, setHastaMano] = useState<string | null>(null);
  const [retocado, setRetocado] = useState<string | null>(null);
  const enviadoEn = useCorreoEnviado(CAMPO_WHATSAPP_TIEMPOS, exp.id_expediente, true);
  const enVerde = !!enviadoEn;
  const sacadas = useMemo(() => extraerFechasPedido(pegado), [pegado]);
  // El texto pegado debe ser el pedido de ESTE coche: se contrasta su bastidor con el del expediente
  const contraste = useMemo(() => contrastarBastidor(pegado, exp.vin), [pegado, exp.vin]);
  const desde = desdeMano ?? sacadas.desde;
  const hasta = hastaMano ?? sacadas.hasta;
  const acordada = acordadaMano ?? sacadas.acordada;
  const riesgo = evaluarRetraso(hasta, acordada, margen);
  const delUso = plantillas.filter((p) => p.uso === "tiempos");
  const usada = delUso.find((p) => p.id === elegida) ?? plantillaPropuesta(plantillas, "tiempos", riesgo.retraso);
  const redactado = redactarTiempos(usada?.texto ?? PLANTILLA_TIEMPOS, { cliente: exp.cliente?.nombre ?? "", desde, hasta, acordada });
  const texto = retocado ?? redactado.texto;
  const telefono = exp.cliente?.telefonos[0]?.telefono ?? "";
  const numero = numeroWhatsapp(telefono);

  const cambiar = async (verde: boolean, textoAbierto = "") => {
    try {
      await cambiarSobre(CAMPO_WHATSAPP_TIEMPOS, exp.id_expediente, verde, verde ? { texto: textoAbierto, para: telefono } : undefined);
    } catch (e) {
      mostrar(e instanceof Error ? e.message : "No se pudo cambiar el color del botón", "error");
    }
  };
  const abrir = async () => {
    if (contraste.estado === "distinto") {
      const seguir = await confirmar({
        titulo: "El pedido pegado no es de este coche",
        texto: `El texto pegado trae el bastidor ${contraste.encontrados.join(", ")} y este expediente es el ${contraste.delExpediente}. ¿Enviar igualmente?`,
        aceptar: "Enviar igualmente",
        peligro: true,
      });
      if (!seguir) return;
    }
    window.open(enlaceWhatsapp(numero, texto), "_blank", "noopener,noreferrer");
    // Se espera a que quede guardado: así el histórico del Centro de envíos ya lo enseña al volver
    await cambiar(true, texto);
    alCerrar();
  };

  return (
    <Modal
      titulo={`WhatsApp: tiempos de entrega${exp.cliente?.nombre ? ` · ${exp.cliente.nombre}` : ""}`}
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
          <button type="button" className="btn btn-primary" onClick={() => void abrir()} disabled={!numero || !texto.trim()}>
            💬 Abrir WhatsApp
          </button>
        </>
      }
    >
      {enviadoEn && (
        <AvisoYaEnviado detalle="Si vuelves a abrirlo y lo envías, llegará otro mensaje.">✅ Este WhatsApp ya se abrió el {fechaHoraEnvio(enviadoEn)}</AvisoYaEnviado>
      )}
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
            setAcordadaMano(null);
            setElegida(null);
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
      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "center", fontSize: "0.9rem" }}>
        Fecha acordada con el cliente
        <input className="form-input" value={acordada} onChange={(e) => { setAcordadaMano(e.target.value); setElegida(null); setRetocado(null); }} placeholder="dd/mm/aaaa" aria-label="Fecha acordada" style={{ width: "130px" }} />
        {riesgo.retraso === null ? (
          <span style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>Sin las tres fechas no se puede comprobar si hay riesgo de retraso.</span>
        ) : riesgo.retraso ? (
          <span style={{ color: "var(--warning)", fontWeight: 700, fontSize: "0.85rem" }}>
            ⚠️ {riesgo.dias !== null && riesgo.dias < 0 ? `El «hasta» pasa ${-riesgo.dias} días de la fecha acordada` : `El «hasta» queda a ${riesgo.dias} días de la fecha acordada (margen: ${margen})`}: mensaje de retrasos
          </span>
        ) : (
          <span style={{ color: "var(--success)", fontSize: "0.85rem" }}>✓ Margen suficiente ({riesgo.dias} días)</span>
        )}
      </div>
      {delUso.length > 1 && (
        <label style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "0.9rem" }}>
          Plantilla
          <select className="form-input" value={usada?.id ?? ""} onChange={(e) => { setElegida(e.target.value); setRetocado(null); }} style={{ width: "auto" }}>
            {delUso.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
      )}
      {contraste.estado === "distinto" && (
        <div role="alert" style={{ padding: "8px 12px", borderLeft: "4px solid var(--danger)", background: "var(--bg-card)", borderRadius: "var(--radius-sm)", fontSize: "0.9rem" }}>
          <strong style={{ color: "var(--danger)" }}>⛔ Este pedido no parece de este expediente</strong>
          <div style={{ fontSize: "0.85rem", color: "var(--text-secondary)" }}>
            Bastidor del texto pegado: <b>{contraste.encontrados.join(", ")}</b> · Bastidor del expediente: <b>{contraste.delExpediente}</b>. Revisa que has copiado el pedido correcto.
          </div>
        </div>
      )}
      {contraste.estado === "ok" && <div style={{ color: "var(--success)", fontSize: "0.85rem" }}>✓ El bastidor del texto pegado coincide con el del expediente ({contraste.bastidor}).</div>}
      {contraste.estado === "sin_bastidor_en_texto" && <div style={{ color: "var(--warning)", fontSize: "0.85rem" }}>⚠️ No encuentro ningún bastidor en el texto pegado: no puedo comprobar que sea el pedido de este coche.</div>}
      {contraste.estado === "expediente_sin_bastidor" && <div style={{ color: "var(--warning)", fontSize: "0.85rem" }}>⚠️ El expediente no tiene bastidor: no puedo comprobar que el texto pegado sea de este coche{contraste.encontrados.length ? ` (el texto trae ${contraste.encontrados.join(", ")})` : ""}.</div>}
      {pegado.trim() && (!sacadas.desde || !sacadas.hasta) && (
        <div style={{ color: "var(--warning)", fontSize: "0.88rem" }}>⚠️ No he encontrado {!sacadas.desde && !sacadas.hasta ? "ninguna de las dos fechas" : !sacadas.desde ? "la fecha «desde»" : "la fecha «hasta»"} en el texto: escríbela a mano.</div>
      )}
      {redactado.faltan.length > 0 && retocado === null && <div style={{ color: "var(--warning)", fontSize: "0.88rem" }}>⚠️ Falta: {redactado.faltan.join(", ")}.</div>}
      <textarea className="form-input" rows={8} value={texto} onChange={(e) => setRetocado(e.target.value)} aria-label="Mensaje de WhatsApp" style={{ resize: "vertical", fontSize: "0.9rem", lineHeight: 1.45 }} />
    </Modal>
  );
}
