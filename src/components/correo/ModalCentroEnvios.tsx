"use client";

import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Modal from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { llamar, textoError } from "@/components/comisiones/api";
import ModalWhatsapp from "@/components/expedientes/ModalWhatsapp";
import ModalWhatsappSeguro from "@/components/expedientes/ModalWhatsappSeguro";
import ModalWhatsappTiempos from "@/components/expedientes/ModalWhatsappTiempos";
import {
  CAMPO_RETOMA,
  CAMPO_TALLER,
  CLAVE_CORREO_BOTONES,
  FECHAS_CON_SOBRE,
  leerBotonesFecha,
  type BotonFecha,
  type CorreoDto,
  type EnvioManualDto,
  type EstadoCorreo,
} from "@/lib/correo";
import { cambiarSobre, refrescarCorreosEnviados, useCorreoEnviado } from "@/lib/correo-enviados";
import { formatDate } from "@/lib/date-utils";
import type { ExpedienteDto } from "@/lib/dto";
import { usePreferencia } from "@/lib/preferencias";
import { CAMPO_WHATSAPP, CAMPO_WHATSAPP_SEGURO, CAMPO_WHATSAPP_TIEMPOS } from "@/lib/whatsapp";
import { fechaHoraEnvio } from "./AvisoYaEnviado";
import ModalCorreo from "./ModalCorreo";
import { plantillaDeReenvio } from "./plantilla-reenvio";

type CampoFechaExp = (typeof FECHAS_CON_SOBRE)[number]["id"];

/** Un envío posible del expediente (una fila del Centro de envíos). */
interface Envio {
  campo: string;
  icono: string;
  nombre: string;
  tipo: "correo" | "whatsapp";
  /** Configuración del botón en Ajustes de Correo (plantilla, reenvío…). */
  cfg?: BotonFecha;
  /** Por qué no se puede enviar todavía (falta una fecha). */
  falta?: string;
}

/** Nombre corto de cada botón, para el histórico. */
const NOMBRE_CAMPO: Record<string, string> = {
  fecha_expediente: "✉️ Pedido",
  fecha_afectacion: "✉️ Afectación",
  fecha_rci: "✉️ RCI",
  fecha_matriculacion: "✉️ Matriculación",
  fecha_facturacion: "✉️ Facturación",
  fecha_entrega: "✉️ Entrega",
  [CAMPO_TALLER]: "🔧 Taller",
  [CAMPO_WHATSAPP]: "💬 WhatsApp al cliente",
  [CAMPO_WHATSAPP_SEGURO]: "🛡️ WhatsApp del seguro",
  [CAMPO_WHATSAPP_TIEMPOS]: "🚗 WhatsApp de tiempos",
  [CAMPO_RETOMA]: "♻️ Retoma",
};

const ESTADO_CORREO: Record<EstadoCorreo, { texto: string; color: string }> = {
  borrador: { texto: "✋ En la cola, por revisar", color: "var(--warning)" },
  programado: { texto: "⏳ En la cola, se enviará solo", color: "var(--primary)" },
  enviando: { texto: "📤 Enviando…", color: "var(--primary)" },
  enviado: { texto: "✅ Enviado", color: "var(--success)" },
  error: { texto: "❌ Con error", color: "var(--danger)" },
  cancelado: { texto: "🚫 Cancelado", color: "var(--text-muted)" },
};

const EN_COLA: EstadoCorreo[] = ["borrador", "programado", "enviando", "error"];

/** Los envíos del expediente, en el orden del proceso de venta: los WhatsApp siempre y los correos que estén activados en Ajustes. */
function enviosDelExpediente(exp: ExpedienteDto, botones: Record<string, BotonFecha>): Envio[] {
  const nombreFecha = (id: CampoFechaExp) => FECHAS_CON_SOBRE.find((f) => f.id === id)?.nombre ?? id;
  const correo = (id: CampoFechaExp, nombre: string): Envio | null => {
    const cfg = botones[id];
    if (!cfg?.activo) return null;
    return { campo: id, icono: "✉️", nombre, tipo: "correo", cfg, falta: exp[id] ? undefined : `Falta la ${nombreFecha(id)}` };
  };
  const esVo = exp.estadoVehiculo?.clase === "VO";
  const lista: (Envio | null)[] = [
    { campo: CAMPO_WHATSAPP_TIEMPOS, icono: "🚗", nombre: "WhatsApp al cliente: tiempos de entrega", tipo: "whatsapp" },
    correo("fecha_expediente", "Correo del pedido"),
    correo("fecha_afectacion", "Correo de la afectación"),
    correo("fecha_rci", "Correo de RCI"),
    { campo: CAMPO_WHATSAPP_SEGURO, icono: "🛡️", nombre: "WhatsApp al compañero del seguro", tipo: "whatsapp" },
    correo("fecha_matriculacion", "Correo de la matriculación"),
    {
      campo: CAMPO_WHATSAPP,
      icono: "💬",
      nombre: "WhatsApp al cliente: matrícula y entrega",
      tipo: "whatsapp",
      falta: exp.fecha_matriculacion || esVo ? undefined : "Falta la F. Matriculación",
    },
    correo("fecha_facturacion", "Correo de la facturación"),
    correo("fecha_entrega", "Correo de la entrega"),
    botones[CAMPO_TALLER]?.activo
      ? { campo: CAMPO_TALLER, icono: "🔧", nombre: "Correo al taller", tipo: "correo", cfg: botones[CAMPO_TALLER] }
      : null,
    exp.retoma_matricula || exp.retoma_vehiculo
      ? { campo: CAMPO_RETOMA, icono: "♻️", nombre: "Correo de la retoma (Post-venta)", tipo: "correo" }
      : null,
  ];
  return lista.filter((x): x is Envio => x !== null);
}

/** Una fila del Centro de envíos: estado (pendiente, en cola, enviado), enviar o reenviar, y cambio a mano de azul a verde. */
function FilaEnvio({
  envio,
  exp,
  enCola,
  alEnviar,
  alCambiar,
}: {
  envio: Envio;
  exp: ExpedienteDto;
  enCola: number;
  alEnviar: (envio: Envio, yaEnviado: string | null) => void;
  alCambiar: (envio: Envio, verde: boolean) => void;
}) {
  const enviadoEn = useCorreoEnviado(envio.campo, exp.id_expediente, true);
  let estado: ReactNode;
  if (enviadoEn) estado = <span style={{ color: "var(--success)", fontWeight: 600 }}>✅ Enviado el {fechaHoraEnvio(enviadoEn)}</span>;
  else if (enCola > 0) estado = <span style={{ color: "var(--warning)", fontWeight: 600 }}>⏳ En la cola sin enviar</span>;
  else if (envio.falta) estado = <span style={{ color: "var(--text-muted)" }}>{envio.falta}</span>;
  else estado = <span style={{ color: "var(--primary)" }}>Pendiente</span>;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "10px",
        padding: "8px 10px",
        borderRadius: "var(--radius-sm)",
        border: "1px solid var(--border-light)",
        borderLeft: `4px solid ${enviadoEn ? "var(--success)" : enCola > 0 ? "var(--warning)" : "var(--border-light)"}`,
        flexWrap: "wrap",
      }}
    >
      <span style={{ fontSize: "1.1rem", width: "24px", textAlign: "center" }} aria-hidden="true">
        {envio.icono}
      </span>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: "220px", gap: "2px" }}>
        <strong style={{ fontSize: "0.92rem" }}>{envio.nombre}</strong>
        <span style={{ fontSize: "0.82rem" }}>{estado}</span>
      </div>
      <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
        <button
          type="button"
          className="btn btn-secondary"
          style={{ padding: "3px 10px", fontSize: "0.8rem" }}
          onClick={() => alCambiar(envio, !enviadoEn)}
          title={enviadoEn ? "Devuelve el botón a azul (como si no se hubiera enviado)" : "Pone el botón en verde sin enviar nada"}
        >
          {enviadoEn ? "🔵 Volver a azul" : "✅ Marcar enviado"}
        </button>
        <button
          type="button"
          className={enviadoEn ? "btn btn-secondary" : "btn btn-primary"}
          style={{ padding: "3px 12px", fontSize: "0.82rem", minWidth: "92px" }}
          disabled={!!envio.falta && !enviadoEn}
          onClick={() => alEnviar(envio, enviadoEn)}
          title={envio.falta && !enviadoEn ? envio.falta : undefined}
        >
          {enviadoEn ? "🔁 Reenviar" : envio.tipo === "whatsapp" ? "💬 Enviar" : "📤 Enviar"}
        </button>
      </div>
    </div>
  );
}

/**
 * Centro de envíos del expediente (estrella roja ⭐ de la fecha de expediente): todos los correos y WhatsApp de los botones
 * de la lista en un solo sitio, con su estado, y el histórico de lo enviado. Un reenvío siempre pide confirmación.
 */
export default function ModalCentroEnvios({ exp, alCerrar }: { exp: ExpedienteDto; alCerrar: () => void }) {
  const { mostrar, confirmar } = useToast();
  const [guardado] = usePreferencia(CLAVE_CORREO_BOTONES);
  const envios = enviosDelExpediente(exp, leerBotonesFecha(guardado));
  const [correos, setCorreos] = useState<CorreoDto[] | null>(null);
  const [manuales, setManuales] = useState<EnvioManualDto[]>([]);
  const [abierto, setAbierto] = useState<{ envio: Envio; plantilla: number | null } | null>(null);
  const [viendo, setViendo] = useState<CorreoDto | null>(null);
  const [viendoWa, setViendoWa] = useState<EnvioManualDto | null>(null);

  const cargar = useCallback(() => {
    const q = new URLSearchParams({ id_expediente: String(exp.id_expediente) });
    llamar<CorreoDto[]>(`/api/correo/cola?${q}`)
      .then((r) => setCorreos(r.data))
      .catch((e: unknown) => {
        setCorreos([]);
        mostrar(textoError(e), "error");
      });
    llamar<EnvioManualDto[]>(`/api/correo/enviados?historial=${exp.id_expediente}`)
      .then((r) => setManuales(r.data))
      .catch(() => setManuales([]));
  }, [exp.id_expediente, mostrar]);
  useEffect(() => {
    cargar();
  }, [cargar]);

  const cerrarEnvio = () => {
    setAbierto(null);
    setViendo(null);
    refrescarCorreosEnviados();
    cargar();
  };

  const enviar = async (envio: Envio, yaEnviado: string | null) => {
    const enCola = (correos ?? []).filter((c) => c.campo === envio.campo && EN_COLA.includes(c.estado)).length;
    if (yaEnviado) {
      const ok = await confirmar({
        titulo: "¿Reenviar?",
        texto: `«${envio.nombre}» ya se envió el ${fechaHoraEnvio(yaEnviado)}. Si sigues, el cliente recibirá otro.`,
        aceptar: "Sí, preparar otro",
      });
      if (!ok) return;
    } else if (enCola > 0) {
      const ok = await confirmar({
        titulo: "Ya hay uno en la cola",
        texto: `Hay ${enCola === 1 ? "un correo" : `${enCola} correos`} de «${envio.nombre}» en la cola sin enviar. ¿Preparar otro igualmente?`,
        aceptar: "Preparar otro",
      });
      if (!ok) return;
    }
    let plantilla = envio.cfg?.id_plantilla ?? null;
    if (envio.cfg && yaEnviado) plantilla = await plantillaDeReenvio(envio.cfg.id_plantilla_reenvio, envio.cfg.id_plantilla, envio.campo);
    setAbierto({ envio, plantilla });
  };

  const cambiarColor = async (envio: Envio, verde: boolean) => {
    try {
      await cambiarSobre(envio.campo, exp.id_expediente, verde);
      mostrar(verde ? "Marcado como enviado" : "Vuelto a azul");
      cargar();
    } catch (e) {
      mostrar(textoError(e), "error");
    }
  };

  // El histórico: correos (cualquier estado) y lo hecho a mano (WhatsApp abiertos y cambios de color), lo último primero
  const historico = [
    ...(correos ?? []).map((c) => ({ tipo: "correo" as const, fecha: c.enviado_en ?? c.creado_en, c })),
    ...manuales.map((m) => ({ tipo: "manual" as const, fecha: m.creado_en, m })),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));

  const cliente = exp.cliente;
  const telefono = cliente?.telefonos[0]?.telefono ?? "";
  const email = cliente?.emails[0]?.email ?? "";
  const coche = [exp.modelo?.marca?.nombre, exp.modelo?.nombre_modelo].filter(Boolean).join(" ");
  const esVo = exp.estadoVehiculo?.clase === "VO";

  const subtitulo: CSSProperties = { fontSize: "0.95rem", margin: "6px 0 2px", color: "var(--text-primary)" };

  return (
    <>
      <Modal
        titulo={
          <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <span style={{ color: "var(--danger)" }} aria-hidden="true">
              ★
            </span>
            Centro de envíos{cliente?.nombre ? ` · ${cliente.nombre}` : ""}
          </span>
        }
        ancho="min(calc(96 * var(--uvw)), 860px)"
        pie={
          <button type="button" className="btn btn-secondary" onClick={alCerrar}>
            Cerrar
          </button>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "10px", overflowY: "auto", maxHeight: "calc(70 * var(--uvh))", paddingRight: "4px" }}>
          <div
            style={{
              display: "flex",
              gap: "6px 18px",
              flexWrap: "wrap",
              fontSize: "0.88rem",
              padding: "8px 12px",
              background: "var(--bg-card)",
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--border-light)",
            }}
          >
            <span>
              Expediente <b>{exp.id_expediente}</b>
            </span>
            <span>📞 {telefono || "sin teléfono"}</span>
            <span>✉️ {email || "sin email"}</span>
            {coche && <span>🚗 {coche}{exp.matricula ? ` · ${exp.matricula}` : ""}</span>}
            {exp.fecha_expediente && <span>📅 Pedido {formatDate(exp.fecha_expediente)}</span>}
          </div>

          <h4 style={subtitulo}>Envíos</h4>
          {correos === null ? (
            <span style={{ color: "var(--text-muted)", fontSize: "0.88rem" }}>Cargando…</span>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              {envios.map((e) => (
                <FilaEnvio
                  key={e.campo}
                  envio={e}
                  exp={exp}
                  enCola={correos.filter((c) => c.campo === e.campo && EN_COLA.includes(c.estado)).length}
                  alEnviar={(x, ya) => void enviar(x, ya)}
                  alCambiar={(x, v) => void cambiarColor(x, v)}
                />
              ))}
            </div>
          )}
          <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
            Salen los WhatsApp y los correos activados en Configuración › Correo › Botón ✉️ de las fechas. Los correos siempre se abren para
            revisarlos antes de enviar.
          </span>

          <h4 style={subtitulo}>Histórico</h4>
          {historico.length === 0 ? (
            <span style={{ color: "var(--text-muted)", fontSize: "0.88rem" }}>Todavía no se ha enviado nada desde la app a este expediente.</span>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              {historico.map((h) => {
                const fila: CSSProperties = { display: "flex", gap: "10px", alignItems: "center", fontSize: "0.85rem", padding: "5px 8px", borderBottom: "1px solid var(--border-light)", flexWrap: "wrap" };
                const boton = { padding: "2px 8px", fontSize: "0.78rem" };
                if (h.tipo === "correo") {
                  return (
                    <div key={`c${h.c.id}`} style={fila}>
                      <span style={{ color: "var(--text-muted)", minWidth: "150px" }}>{fechaHoraEnvio(h.fecha)}</span>
                      <Canal tipo="correo" />
                      <span style={{ minWidth: "150px" }}>{h.c.campo ? (NOMBRE_CAMPO[h.c.campo] ?? h.c.campo) : "Correo"}</span>
                      <span style={{ flex: 1, minWidth: "200px" }}>
                        {h.c.asunto || "(sin asunto)"} <span style={{ color: "var(--text-muted)" }}>→ {h.c.para || "sin destinatario"}</span>
                      </span>
                      <span style={{ color: ESTADO_CORREO[h.c.estado].color, fontWeight: 600 }}>{ESTADO_CORREO[h.c.estado].texto}</span>
                      <button type="button" className="btn btn-secondary" style={boton} onClick={() => setViendo(h.c)}>
                        Ver
                      </button>
                    </div>
                  );
                }
                const m = h.m;
                const esWa = m.campo.startsWith("whatsapp");
                const primeraLinea = m.texto.split("\n").find((l) => l.trim()) ?? "";
                return (
                  <div key={`m${m.id}`} style={fila}>
                    <span style={{ color: "var(--text-muted)", minWidth: "150px" }}>{fechaHoraEnvio(h.fecha)}</span>
                    <Canal tipo={esWa ? "whatsapp" : "correo"} />
                    <span style={{ minWidth: "150px" }}>{NOMBRE_CAMPO[m.campo] ?? m.campo}</span>
                    <span style={{ flex: 1, minWidth: "200px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={m.texto || undefined}>
                      {m.texto ? primeraLinea : m.verde ? "Marcado como enviado a mano" : "Vuelto a azul a mano"}{" "}
                      <span style={{ color: "var(--text-muted)" }}>
                        {m.para ? `→ ${m.para}` : ""}
                        {m.usuario ? ` · ${m.usuario}` : ""}
                      </span>
                    </span>
                    <span style={{ color: m.verde ? "var(--success)" : "var(--text-muted)", fontWeight: 600 }}>{m.texto ? "✅ Abierto" : m.verde ? "✋ A mano" : "🔵 A azul"}</span>
                    {m.texto ? (
                      <button type="button" className="btn btn-secondary" style={boton} onClick={() => setViendoWa(m)}>
                        Ver
                      </button>
                    ) : (
                      <span style={{ ...boton, visibility: "hidden" }} aria-hidden="true">
                        Ver
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
            Del WhatsApp se guarda el texto desde el 03/12/2026; de los anteriores solo se sabe la fecha (sale en su fila de arriba).
          </span>
        </div>
      </Modal>

      {abierto?.envio.tipo === "correo" && (
        <ModalCorreo
          correo={null}
          inicial={{
            id_expediente: exp.id_expediente,
            clave: abierto.envio.campo,
            cliente: cliente?.nombre ?? null,
            es_vo: esVo,
            predefinido: abierto.envio.cfg ? { plantilla: abierto.plantilla, cuenta: null, para: "" } : undefined,
          }}
          alCerrar={cerrarEnvio}
          alGuardar={cerrarEnvio}
        />
      )}
      {abierto?.envio.campo === CAMPO_WHATSAPP_TIEMPOS && <ModalWhatsappTiempos exp={exp} alCerrar={cerrarEnvio} />}
      {abierto?.envio.campo === CAMPO_WHATSAPP_SEGURO && <ModalWhatsappSeguro exp={exp} alCerrar={cerrarEnvio} />}
      {abierto?.envio.campo === CAMPO_WHATSAPP && <ModalWhatsapp exp={exp} alCerrar={cerrarEnvio} />}
      {viendo && <ModalCorreo correo={viendo} alCerrar={cerrarEnvio} alGuardar={cerrarEnvio} />}
      {viendoWa && (
        <Modal
          titulo={`💬 ${NOMBRE_CAMPO[viendoWa.campo] ?? "WhatsApp"} · ${fechaHoraEnvio(viendoWa.creado_en)}`}
          ancho="min(calc(96 * var(--uvw)), 560px)"
          pie={
            <button type="button" className="btn btn-secondary" onClick={() => setViendoWa(null)}>
              Cerrar
            </button>
          }
        >
          <div style={{ fontSize: "0.88rem", color: "var(--text-secondary)" }}>
            Para: <b>{viendoWa.para || "—"}</b>
            {viendoWa.usuario ? ` · abierto por ${viendoWa.usuario}` : ""}
          </div>
          <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: "0.9rem", lineHeight: 1.45, margin: 0, padding: "10px", background: "var(--bg-card)", borderRadius: "var(--radius-sm)" }}>{viendoWa.texto}</pre>
        </Modal>
      )}
    </>
  );
}

/** Etiqueta del canal en el histórico: correo (azul) o WhatsApp (verde). */
function Canal({ tipo }: { tipo: "correo" | "whatsapp" }) {
  const wa = tipo === "whatsapp";
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "4px",
        minWidth: "92px",
        justifyContent: "center",
        padding: "1px 8px",
        borderRadius: "999px",
        fontSize: "0.74rem",
        fontWeight: 700,
        color: wa ? "var(--success)" : "var(--primary)",
        background: wa ? "rgba(34,197,94,0.14)" : "rgba(59,130,246,0.14)",
      }}
    >
      {wa ? "💬 WhatsApp" : "✉️ Email"}
    </span>
  );
}
