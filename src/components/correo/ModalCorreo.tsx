"use client";

import { useEffect, useState, type ReactNode } from "react";
import Modal from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { llamar, textoError } from "@/components/comisiones/api";
import { esCampoSobre, type CorreoDto, type CuentaDto, type PlantillaDto } from "@/lib/correo";
import { cambiarSobre, marcarCorreoEnviado, useCorreoEnviado } from "@/lib/correo-enviados";
import { guardarPreferencia, usePreferencia } from "@/lib/preferencias";
import AvisoYaEnviado, { fechaHoraEnvio } from "./AvisoYaEnviado";
import EditorHtml from "./EditorHtml";

interface Adjunto {
  id: number;
  nombre: string;
  tipo: string;
}

/** Crear un correo nuevo o revisar/editar uno de la cola. Con una plantilla y un número de expediente, se rellena solo. */
export default function ModalCorreo({
  correo,
  inicial,
  alCerrar,
  alGuardar,
  extraPie,
  textoCancelar,
}: {
  correo: CorreoDto | null;
  /** Para un correo nuevo: el expediente de partida y una clave con la que se recuerda lo que se elige (el botón ✉️ de las fechas). */
  inicial?: {
    id_expediente: number;
    clave: string;
    /** Nombre del cliente del expediente (sale en el título de la ventana). */
    cliente?: string | null;
    /** Expediente de coche usado: los VO casi nunca llevan correo, así que en todas sus fechas se ofrece cambiar el sobre a mano. */
    es_vo?: boolean;
    /** Texto que se muestra arriba del correo (por ejemplo, por qué se ofrece este correo). */
    aviso?: string;
    /** Título de la ventana en lugar de «Nuevo correo». */
    titulo?: string;
    predefinido?: {
      plantilla: number | null;
      cuenta: number | null;
      para: string;
    };
  };
  alCerrar: () => void;
  alGuardar: () => void;
  /** Botones extra en el pie (por ejemplo «Saltar todos» en una cola de correos). */
  extraPie?: ReactNode;
  /** Texto del botón de cancelar (por defecto «Cancelar»). */
  textoCancelar?: string;
}) {
  const { mostrar } = useToast();
  // El sobre se puede cambiar a mano (verde/azul) en la fecha de expediente de cualquier coche y en todas las de un usado
  const conmutable = !!inicial && (!!inicial.es_vo || inicial.clave === "fecha_expediente" || inicial.clave === "taller");
  const enVerde = !!useCorreoEnviado(inicial?.clave ?? "fecha_expediente", inicial?.id_expediente ?? 0, conmutable);
  // ¿Ya se envió este correo (o se marcó en verde a mano)? ¿Hay otro igual en la cola? Se avisa arriba para no repetirlo sin querer
  const marcadoEn = useCorreoEnviado(
    inicial?.clave ?? "fecha_expediente",
    inicial?.id_expediente ?? 0,
    !correo && !!inicial && esCampoSobre(inicial.clave),
  );
  const [previos, setPrevios] = useState<CorreoDto[]>([]);
  useEffect(() => {
    if (correo || !inicial) return;
    const q = new URLSearchParams({
      id_expediente: String(inicial.id_expediente),
      estados: "enviado,borrador,programado,enviando,error",
    });
    llamar<CorreoDto[]>(`/api/correo/cola?${q}`)
      .then((r) => setPrevios(r.data.filter((c) => c.campo === inicial.clave)))
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const ultimoEnviado = previos
    .filter((c) => c.estado === "enviado" && c.enviado_en)
    .sort((a, b) => (b.enviado_en ?? "").localeCompare(a.enviado_en ?? ""))[0];
  const enCola = previos.filter((c) => ["borrador", "programado", "enviando", "error"].includes(c.estado));
  const vecesEnviado = previos.filter((c) => c.estado === "enviado").length;
  const nombreCliente = correo ? correo.cliente : (inicial?.cliente ?? null);
  const [guardado] = usePreferencia(
    `correo-fecha-${inicial?.clave ?? "ninguna"}`,
  );
  const [recordado] = useState(() => {
    try {
      if (
        inicial?.predefinido &&
        (inicial.predefinido.plantilla ||
          inicial.predefinido.cuenta ||
          inicial.predefinido.para)
      )
        return inicial.predefinido;
      return inicial && guardado
        ? (JSON.parse(guardado) as {
            plantilla: number | null;
            para: string;
            cuenta: number | null;
          })
        : null;
    } catch {
      return null;
    }
  });
  const [cuentas, setCuentas] = useState<CuentaDto[]>([]);
  const [plantillas, setPlantillas] = useState<PlantillaDto[]>([]);
  const [idCuenta, setIdCuenta] = useState<number | null>(
    correo?.id_cuenta ?? recordado?.cuenta ?? null,
  );
  const [idPlantilla, setIdPlantilla] = useState<number | null>(
    recordado?.plantilla ?? null,
  );
  const [expediente, setExpediente] = useState(
    correo?.id_expediente
      ? String(correo.id_expediente)
      : inicial
        ? String(inicial.id_expediente)
        : "",
  );
  const [para, setPara] = useState(correo?.para ?? recordado?.para ?? "");
  const [cc, setCc] = useState(correo?.cc ?? "");
  const [cco, setCco] = useState(correo?.cco ?? "");
  const [asunto, setAsunto] = useState(correo?.asunto ?? "");
  const [cuerpo, setCuerpo] = useState(correo?.cuerpo ?? "");
  const [claveEditor, setClaveEditor] = useState(0);
  const [adjuntos, setAdjuntos] = useState<number[]>(correo?.adjuntos ?? []);
  const [disponibles, setDisponibles] = useState<Adjunto[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const idExp = Number(expediente.replace(/\D/g, "")) || null;

  useEffect(() => {
    llamar<CuentaDto[]>("/api/correo/cuentas")
      .then((r) => {
        setCuentas(r.data);
        setIdCuenta((x) => x ?? r.data.find((c) => c.activa)?.id ?? null);
      })
      .catch(() => undefined);
    llamar<PlantillaDto[]>("/api/correo/plantillas")
      .then((r) => setPlantillas(r.data))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!idExp) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDisponibles([]);
      return;
    }
    llamar<Adjunto[]>(`/api/adjuntos?idExpediente=${idExp}`)
      .then((r) => setDisponibles(r.data))
      .catch(() => setDisponibles([]));
  }, [idExp]);

  // Con una plantilla recordada, se cargan su asunto y su cuerpo al abrir
  useEffect(() => {
    if (!recordado?.plantilla || correo) return;
    const p = plantillas.find((x) => x.id === recordado.plantilla);
    if (p) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAsunto(p.asunto);
      if (p.para && !p.para.includes("{")) setPara(p.para);
      if (p.cc && !p.cc.includes("{")) setCc(p.cc);
      if (p.cco && !p.cco.includes("{")) setCco(p.cco);
      if (p.id_cuenta && cuentas.some((c) => c.id === p.id_cuenta))
        setIdCuenta(p.id_cuenta);
      setCuerpo(p.cuerpo);
      setClaveEditor((k) => k + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plantillas, cuentas]);

  const guardar = async (enviarYa = false) => {
    setOcupado(true);
    try {
      if (correo) {
        await llamar(`/api/correo/cola?id=${correo.id}`, {
          method: "PUT",
          cuerpo: {
            id_cuenta: idCuenta,
            para,
            cc,
            cco,
            asunto,
            cuerpo,
            adjuntos,
          },
        });
      } else {
        const r = await llamar<CorreoDto>("/api/correo/cola", {
          method: "POST",
          cuerpo: {
            id_cuenta: idCuenta,
            id_plantilla: idPlantilla,
            id_expediente: idExp,
            campo: inicial?.clave ?? null,
            para,
            cc,
            cco,
            asunto,
            cuerpo,
            adjuntos,
          },
        });
        if (inicial)
          guardarPreferencia(
            `correo-fecha-${inicial.clave}`,
            JSON.stringify({ plantilla: idPlantilla, para, cuenta: idCuenta }),
          );
        if (enviarYa) {
          const e = await llamar<{ hechos: number; fallos?: string[] }>(
            "/api/correo/cola",
            { method: "PATCH", cuerpo: { ids: [r.data.id], accion: "enviar" } },
          );
          if (e.data.fallos?.length) throw new Error(e.data.fallos[0]);
          if (inicial)
            marcarCorreoEnviado(inicial.clave, inicial.id_expediente);
          mostrar("Correo enviado");
        } else mostrar("Correo añadido a la cola de Correo");
      }
      alGuardar();
    } catch (e) {
      mostrar(textoError(e), "error");
    } finally {
      setOcupado(false);
    }
  };
  const soloLectura =
    correo !== null &&
    !["borrador", "programado", "error"].includes(correo.estado);

  return (
    <Modal
      titulo={
        (correo ? (soloLectura ? "Correo" : "Revisar el correo") : (inicial?.titulo ?? "Nuevo correo")) +
        (nombreCliente ? ` · ${nombreCliente}` : "")
      }
      ancho="min(calc(96 * var(--uvw)), 820px)"
      pie={
        <>
          {!soloLectura && !correo && inicial && conmutable && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={async () => {
                setOcupado(true);
                try {
                  await cambiarSobre(inicial.clave, inicial.id_expediente, !enVerde);
                  alCerrar();
                } catch (e) {
                  mostrar(textoError(e), "error");
                  setOcupado(false);
                }
              }}
              disabled={ocupado}
              title={enVerde ? "Devuelve el sobre a azul (como si no se hubiera enviado)" : "Pone el sobre en verde sin enviar ningún correo"}
            >
              {enVerde ? "🔵 Volver a azul" : "✅ Pasar a verde"}
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={alCerrar}
            disabled={ocupado}
          >
            {soloLectura ? "Cerrar" : (textoCancelar ?? "Cancelar")}
          </button>
          {extraPie}
          {!soloLectura && (
            <>
              {!correo && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void guardar(false)}
                  disabled={ocupado}
                >
                  Dejar en la cola
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void guardar(!correo)}
                disabled={ocupado}
              >
                {correo ? "Guardar cambios" : "📤 Enviar ahora"}
              </button>
            </>
          )}
        </>
      }
    >
      {!correo && ultimoEnviado?.enviado_en && (
        <AvisoYaEnviado
          detalle={
            <>
              Para: {ultimoEnviado.para || "sin destinatario"} · Asunto: {ultimoEnviado.asunto || "(sin asunto)"}
              {vecesEnviado > 1 ? ` · Se ha enviado ${vecesEnviado} veces` : ""}
            </>
          }
        >
          ✅ Este correo ya se envió el {fechaHoraEnvio(ultimoEnviado.enviado_en)}
        </AvisoYaEnviado>
      )}
      {!correo && !ultimoEnviado && marcadoEn && (
        <AvisoYaEnviado detalle="El botón se pasó a verde a mano, sin enviar ningún correo desde la app.">
          ✅ Marcado como enviado el {fechaHoraEnvio(marcadoEn)}
        </AvisoYaEnviado>
      )}
      {!correo && enCola.length > 0 && (
        <AvisoYaEnviado tono="aviso" detalle="Revísalo en Correo → Cola antes de preparar otro.">
          ⏳ Ya hay {enCola.length === 1 ? "un correo" : `${enCola.length} correos`} de este botón en la cola sin enviar
        </AvisoYaEnviado>
      )}
      {!correo && inicial?.aviso && (
        <div
          style={{
            padding: "8px 12px",
            borderLeft: "4px solid var(--warning)",
            background: "var(--bg-card)",
            borderRadius: "var(--radius-sm)",
            fontSize: "0.9rem",
          }}
        >
          {inicial.aviso}
        </div>
      )}
      {correo?.error && (
        <div
          style={{
            padding: "8px 12px",
            border: "1px solid var(--danger)",
            borderRadius: "var(--radius-sm)",
            color: "var(--danger)",
            fontSize: "0.88rem",
          }}
        >
          ⚠️ {correo.error}
          {correo.error.includes("no enviar correos") && !soloLectura && (
            <div style={{ marginTop: "6px" }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={ocupado}
                style={{ padding: "3px 10px", fontSize: "0.82rem" }}
                onClick={async () => {
                  setOcupado(true);
                  try {
                    await llamar("/api/correo/cola", {
                      method: "PATCH",
                      cuerpo: { ids: [correo.id], accion: "cliente" },
                    });
                    mostrar(
                      "Se ha puesto la dirección del cliente en el correo",
                    );
                    alGuardar();
                  } catch (e) {
                    mostrar(textoError(e), "error");
                  } finally {
                    setOcupado(false);
                  }
                }}
              >
                ✉️ Poner la dirección del cliente igualmente
              </button>
            </div>
          )}
        </div>
      )}
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        <label
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "4px",
            flex: 1,
            minWidth: "220px",
          }}
        >
          Desde la cuenta
          <select
            className="form-input"
            value={idCuenta ?? ""}
            disabled={soloLectura}
            onChange={(e) =>
              setIdCuenta(e.target.value ? Number(e.target.value) : null)
            }
          >
            <option value="">— Elige una cuenta —</option>
            {cuentas.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre} ({c.email})
              </option>
            ))}
          </select>
        </label>
        {!correo && (
          <>
            <label
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "4px",
                width: "130px",
              }}
              title="El número del expediente del que se sacan los datos"
            >
              Expediente nº
              <input
                className="form-input"
                inputMode="numeric"
                value={expediente}
                onChange={(e) => setExpediente(e.target.value)}
                placeholder="Ej. 4"
              />
            </label>
            <label
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "4px",
                flex: 1,
                minWidth: "200px",
              }}
            >
              Plantilla
              <select
                className="form-input"
                value={idPlantilla ?? ""}
                onChange={(e) => {
                  const id = e.target.value ? Number(e.target.value) : null;
                  setIdPlantilla(id);
                  const p = plantillas.find((x) => x.id === id);
                  if (p) {
                    setAsunto(p.asunto);
                    if (p.para && !p.para.includes("{")) setPara(p.para);
                    if (p.cc && !p.cc.includes("{")) setCc(p.cc);
                    if (p.cco && !p.cco.includes("{")) setCco(p.cco);
                    if (
                      p.id_cuenta &&
                      cuentas.some((c) => c.id === p.id_cuenta)
                    )
                      setIdCuenta(p.id_cuenta);
                    setCuerpo(p.cuerpo);
                    setClaveEditor((k) => k + 1);
                  }
                }}
              >
                <option value="">— Sin plantilla —</option>
                {plantillas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
        Para (varias direcciones separadas por comas; vacío = el correo del
        cliente)
        <input
          className="form-input"
          value={para}
          readOnly={soloLectura}
          onChange={(e) => setPara(e.target.value)}
          placeholder={
            correo
              ? "Sin destinatario"
              : "Se usará el correo del cliente del expediente"
          }
        />
      </label>
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        <label
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "4px",
            flex: 1,
            minWidth: "220px",
          }}
        >
          CC (copia)
          <input
            className="form-input"
            value={cc}
            readOnly={soloLectura}
            onChange={(e) => setCc(e.target.value)}
          />
        </label>
        <label
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "4px",
            flex: 1,
            minWidth: "220px",
          }}
        >
          CCO (copia oculta)
          <input
            className="form-input"
            value={cco}
            readOnly={soloLectura}
            onChange={(e) => setCco(e.target.value)}
          />
        </label>
      </div>
      <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
        Asunto
        <input
          className="form-input"
          value={asunto}
          readOnly={soloLectura}
          onChange={(e) => setAsunto(e.target.value)}
        />
      </label>
      {soloLectura ? (
        <div
          className="notas-contenido"
          style={{
            border: "1px solid var(--border-light)",
            borderRadius: "var(--radius-sm)",
            padding: "8px 12px",
          }}
          dangerouslySetInnerHTML={{ __html: cuerpo }}
        />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          Mensaje
          <EditorHtml
            key={claveEditor}
            valor={cuerpo}
            alCambiar={setCuerpo}
            conCampos={!correo}
          />
          {!correo && (
            <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
              Con una plantilla y un expediente, los campos entre llaves se
              rellenan al crear el borrador.
            </span>
          )}
        </div>
      )}
      {disponibles.length > 0 && !soloLectura && (
        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          Documentos del expediente que se adjuntan
          {disponibles.map((a) => (
            <label
              key={a.id}
              style={{
                display: "flex",
                gap: "6px",
                alignItems: "center",
                fontSize: "0.88rem",
              }}
            >
              <input
                type="checkbox"
                checked={adjuntos.includes(a.id)}
                onChange={(e) =>
                  setAdjuntos(
                    e.target.checked
                      ? [...adjuntos, a.id]
                      : adjuntos.filter((x) => x !== a.id),
                  )
                }
              />
              📎 {a.nombre}
            </label>
          ))}
        </div>
      )}
    </Modal>
  );
}
