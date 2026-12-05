"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import Modal from "@/components/Modal";
import TablaDatos, { type ColumnaTabla } from "@/components/TablaDatos";
import { EtiquetaMarca } from "@/components/etiquetas";
import { useToast } from "@/components/Toast";
import { llamar, textoError } from "@/components/comisiones/api";
import { InputCentesimas } from "@/components/comisiones/campos";
import { useCarga } from "@/components/comisiones/useCarga";
import { euros, nombreMes } from "@/lib/formato";
import { CONCEPTOS_EMPRESA, type Bloque, type LecturaEmpresa, type LineaCruce } from "@/lib/rejilla/formato-empresa";
import type { DetalleRejillaEmpresa, ResumenRejillaEmpresa } from "@/lib/servicios/rejilla-empresa";

const ESTADO_REJILLA: Record<ResumenRejillaEmpresa["estado"], { texto: string; color: string }> = {
  pendiente: { texto: "⏳ Por revisar", color: "var(--warning)" },
  aparcada: { texto: "⏸ Aparcada", color: "var(--primary)" },
  revisada: { texto: "🟢 Revisada · falta validar", color: "var(--primary)" },
  validada: { texto: "✅ Validada", color: "var(--success)" },
  sin_plan: { texto: "⚠️ Sin plan ese mes", color: "var(--danger)" },
};

const ICONO: Record<LineaCruce["estado"], string> = { ok: "✅", distinto: "⚠️", falta_en_hoja: "❌", falta_en_app: "❓" };
const TEXTO_ESTADO: Record<LineaCruce["estado"], string> = { ok: "Cuadra", distinto: "No coincide", falta_en_hoja: "Falta en la hoja: te faltaría cobrarlo", falta_en_app: "Está en la hoja pero no cuenta en la app" };

const BLOQUES: { id: Bloque; titulo: string; ayuda: string }[] = [
  { id: "coches", titulo: "1 · Coches", ayuda: "Lo más importante: que estén todos los que cuentan este mes y con la financiación bien." },
  { id: "importes", titulo: "2 · Importes por concepto", ayuda: "Unidades y euros de la hoja frente a lo que calcula la app." },
  { id: "adicionales", titulo: "3 · Adicionales", ayuda: "Venta de servicios, acciones y calidad, regularización y otros ajustes." },
  { id: "total", titulo: "Total a percibir", ayuda: "La suma de todo: el total de la hoja frente al neto de la app." },
  { id: "realizacion", titulo: "Realización (informativo)", ayuda: "Coches, financiadas, tasa y escalón que pone la hoja." },
];

/** Lista de rejillas escaneadas del formato nuevo, con su estado, y botón para subir una. */
export default function ValidarRejillaEmpresa({ vendedores, idUsuarioActual, esAdministrador }: { vendedores: { id: number; nombre: string }[]; idUsuarioActual: number; esAdministrador: boolean }) {
  const { mostrar, confirmar } = useToast();
  const [usuario, setUsuario] = useState(idUsuarioActual);
  const { datos: lista, recargar } = useCarga<ResumenRejillaEmpresa[]>(`/api/comisiones/rejilla-empresa?usuario=${usuario}`, []);
  const [abierta, setAbierta] = useState<number | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [mesManual, setMesManual] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const subir = async (f: File) => {
    setLeyendo(true);
    try {
      const q = new URLSearchParams({ usuario: String(usuario), nombre: f.name, ...(mesManual ? { mes: mesManual } : {}) });
      const r = await fetch(`/api/comisiones/rejilla-empresa?${q}`, { method: "POST", headers: { "Content-Type": f.type || "application/pdf" }, body: f, credentials: "same-origin" });
      const j = (await r.json().catch(() => ({}))) as { data?: { id: number; mes: string }; message?: string };
      if (!r.ok || !j.data) throw new Error(j.message ?? `Error ${r.status}`);
      mostrar(`Rejilla de ${nombreMes(j.data.mes)} leída`, "exito");
      recargar();
      setAbierta(j.data.id);
    } catch (e) {
      mostrar(textoError(e), "error");
    } finally {
      setLeyendo(false);
      if (input.current) input.current.value = "";
    }
  };

  const borrar = async (r: ResumenRejillaEmpresa) => {
    const si = await confirmar({ peligro: true, titulo: "¿Borrar la rejilla?", texto: `Se borra la rejilla escaneada de ${nombreMes(r.mes)} y lo que hayas validado en ella. Tu liquidación no cambia, pero sus coches volverán a salir como pendientes de cobro hasta que la subas otra vez.`, aceptar: "Borrar" });
    if (!si) return;
    try {
      await llamar(`/api/comisiones/rejilla-empresa?usuario=${usuario}&id=${r.id}`, { method: "DELETE" });
      mostrar(`Rejilla de ${nombreMes(r.mes)} borrada`, "exito");
      recargar();
    } catch (e) {
      mostrar(textoError(e), "error");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
        {esAdministrador && vendedores.length > 1 && (
          <select className="form-input" value={usuario} onChange={(e) => setUsuario(Number(e.target.value))} style={{ width: "auto" }} aria-label="Vendedor">
            {vendedores.map((v) => (
              <option key={v.id} value={v.id}>
                {v.nombre}
              </option>
            ))}
          </select>
        )}
        <input ref={input} type="file" accept="application/pdf,image/*" style={{ display: "none" }} onChange={(e) => e.target.files?.[0] && void subir(e.target.files[0])} />
        <button type="button" className="btn btn-primary" onClick={() => input.current?.click()} disabled={leyendo}>
          {leyendo ? "⏳ Leyendo la rejilla…" : "📤 Subir rejilla escaneada"}
        </button>
        <label style={{ display: "inline-flex", gap: "6px", alignItems: "center", fontSize: "0.85rem", color: "var(--text-secondary)" }} title="Solo hace falta si la app no consigue leer el mes en la hoja">
          Mes (si no se lee en la hoja)
          <input type="month" className="form-input" value={mesManual} onChange={(e) => setMesManual(e.target.value)} style={{ width: "auto" }} />
        </label>
      </div>
      {lista.length === 0 ? (
        <p style={{ color: "var(--text-muted)" }}>Todavía no has subido ninguna rejilla del formato nuevo.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          {lista.map((r) => (
            <div key={r.id} style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap", padding: "8px 12px", border: "1px solid var(--border-light)", borderRadius: "var(--radius-sm)" }}>
              <b style={{ minWidth: "140px" }}>{nombreMes(r.mes)}</b>
              <span style={{ color: ESTADO_REJILLA[r.estado].color, fontWeight: 700, minWidth: "130px" }}>{ESTADO_REJILLA[r.estado].texto}</span>
              <span style={{ fontSize: "0.88rem" }}>
                Hoja <b>{r.totalHoja === null ? "sin leer" : euros(r.totalHoja)}</b> · App <b>{r.totalApp === null ? "—" : euros(r.totalApp)}</b>
              </span>
              <span style={{ fontSize: "0.85rem", color: "var(--text-secondary)", flex: 1 }}>
                {r.problemas === 0 ? "Todo cuadra" : `${r.problemas} línea${r.problemas === 1 ? "" : "s"} que no cuadra${r.problemas === 1 ? "" : "n"}`}
                {r.pendientes > 0 ? ` · ${r.pendientes} sin decidir` : ""}
                {r.aparcadas > 0 ? ` · ${r.aparcadas} aparcada${r.aparcadas === 1 ? "" : "s"}` : ""}
              </span>
              <button type="button" className="btn btn-secondary" onClick={() => void borrar(r)} title="Borra esta rejilla escaneada (por ejemplo, para subirla otra vez)">
                🗑️ Borrar
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setAbierta(r.id)} title={r.estado === "validada" ? "Ver la rejilla ya validada" : "Revisa la rejilla frente a la app; cuando esté bien, la validas tú dentro"}>
                {r.estado === "validada" ? "Ver" : "Revisar"}
              </button>
            </div>
          ))}
        </div>
      )}
      {abierta !== null && (
        <ModalValidar
          id={abierta}
          usuario={usuario}
          alCerrar={() => {
            setAbierta(null);
            recargar();
          }}
        />
      )}
    </div>
  );
}

/** La ventana de validación: la hoja escaneada a la izquierda y el cruce, bloque a bloque, a la derecha. */
function ModalValidar({ id, usuario, alCerrar }: { id: number; usuario: number; alCerrar: () => void }) {
  const { mostrar, confirmar } = useToast();
  const base = `/api/comisiones/rejilla-empresa?usuario=${usuario}&id=${id}`;
  const { datos: d, recargar } = useCarga<DetalleRejillaEmpresa | null>(base, null);
  const [pagina, setPagina] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [soloProblemas, setSoloProblemas] = useState(false);
  const [corrigiendo, setCorrigiendo] = useState(false);
  const [nota, setNota] = useState<{ clave: string; texto: string } | null>(null);
  const [filtroCoches, setFiltroCoches] = useState<FiltroCoches>("todos");

  const validar = async (clave: string, decision: "correcto" | "aparcado" | null, textoNota = "") => {
    try {
      await llamar(`${base}&accion=validar`, { method: "PUT", cuerpo: { clave, decision, nota: textoNota } });
      setNota(null);
      recargar();
    } catch (e) {
      mostrar(textoError(e), "error");
    }
  };

  const validarRejilla = async (validada: boolean) => {
    if (!d) return;
    if (validada && d.aparcadas > 0) {
      const si = await confirmar({ titulo: "¿Validar con líneas aparcadas?", texto: `Tienes ${d.aparcadas} línea(s) aparcada(s). Si la validas, sus coches contarán como comisionados y lo aparcado seguirá apuntado con su nota.`, aceptar: "Validar" });
      if (!si) return;
    }
    try {
      await llamar(`${base}&accion=validar-rejilla`, { method: "PUT", cuerpo: { validada } });
      mostrar(validada ? `Rejilla de ${nombreMes(d.mes)} validada: sus coches ya cuentan como comisionados` : "Validación deshecha", "exito");
      recargar();
    } catch (e) {
      mostrar(textoError(e), "error");
    }
  };

  const pasarAdicionales = async () => {
    try {
      const r = await llamar<{ creados: number }>(`${base}&accion=adicionales`, { method: "PUT", cuerpo: {} });
      mostrar(r.data.creados ? `${r.data.creados} concepto(s) añadidos a los conceptos del mes` : "Ya estaban en los conceptos del mes", "exito");
      recargar();
    } catch (e) {
      mostrar(textoError(e), "error");
    }
  };

  const borrar = async () => {
    if (!d) return;
    const si = await confirmar({ peligro: true, titulo: "¿Borrar la rejilla?", texto: `Se borra la rejilla escaneada de ${nombreMes(d.mes)} y lo que hayas validado en ella. Tu liquidación no cambia, pero sus coches volverán a salir como pendientes de cobro hasta que la subas otra vez.`, aceptar: "Borrar" });
    if (!si) return;
    try {
      await llamar(base, { method: "DELETE" });
      alCerrar();
    } catch (e) {
      mostrar(textoError(e), "error");
    }
  };

  const antigua = d?.lectura.formato === "antiguo";
  const filtros = filtrosCoches(antigua);
  const tieneAdicionales = !!d && (d.lectura.conceptos.some((c) => c.clave === "servicios" && c.importe) || d.lectura.acciones.some((a) => /calidad/i.test(a.concepto) && a.importe));
  const caja: CSSProperties = { border: "1px solid var(--border-light)", borderRadius: "var(--radius-sm)" };

  // Todo lo buscable de una línea, aunque no tenga columna: estado, motivo, lo que pone la hoja y la app, la decisión y su nota
  const textoBuscable = (l: LineaCruce): string => {
    const v = d?.validaciones[l.clave];
    const c = l.coche;
    return [
      TEXTO_ESTADO[l.estado],
      l.detalle ?? "",
      l.hoja,
      l.app,
      v ? (v.decision === "correcto" ? "dado por bueno correcto" : "aparcado") : l.estado === "ok" ? "" : "sin decidir pendiente",
      v?.nota ?? "",
      c ? [c.clienteHoja, c.clienteApp, c.vehiculoHoja, c.vehiculoApp, c.fechaHoja, c.financiadoHoja === null ? "sin leer" : c.financiadoHoja ? "financiado si" : "financiado no", c.financiadoApp ? "financiado app si" : "financiado app no"].filter(Boolean).join(" ") : "",
    ].join(" ");
  };
  const decision = (l: LineaCruce) => (
    <Decision l={l} v={d?.validaciones[l.clave]} nota={nota?.clave === l.clave ? nota.texto : null} setNota={(t) => setNota(t === null ? null : { clave: l.clave, texto: t })} validar={validar} />
  );
  const alto = "calc(calc(100 * var(--uvh)) - 250px)";

  return (
    <Modal
      pantallaCompleta
      titulo={d ? `🧾 Validar rejilla · ${nombreMes(d.mes)}` : "🧾 Validar rejilla"}
      pie={
        <>
          <button type="button" className="btn btn-secondary" onClick={() => void borrar()} style={{ marginRight: "auto" }}>
            🗑️ Borrar rejilla
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setCorrigiendo((v) => !v)}>
            {corrigiendo ? "Volver al cruce" : "✏️ Corregir lo leído"}
          </button>
          {d && !corrigiendo && d.estado !== "sin_plan" && (d.validadaEn ? (
            <button type="button" className="btn btn-secondary" onClick={() => void validarRejilla(false)} title="Vuelve a dejarla sin validar: sus coches dejan de contar como comisionados">
              ↩️ Deshacer validación
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              style={{ background: d.pendientes > 0 ? undefined : "var(--success)", borderColor: d.pendientes > 0 ? undefined : "var(--success)" }}
              disabled={d.pendientes > 0}
              onClick={() => void validarRejilla(true)}
              title={d.pendientes > 0 ? `Antes, decide las ${d.pendientes} línea(s) que no cuadran (Correcto o Aparcar)` : "Confirmas que has revisado la rejilla: sus coches pasan a contar como comisionados"}
            >
              ✅ Validar rejilla
            </button>
          ))}
          <button type="button" className="btn btn-primary" onClick={alCerrar}>
            Cerrar
          </button>
        </>
      }
    >
      {!d ? (
        <p>Cargando…</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px", minHeight: 0 }}>
          {/* Resumen arriba, siempre a la vista */}
          <div style={{ ...caja, padding: "8px 12px", display: "flex", gap: "14px", flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ color: ESTADO_REJILLA[d.estado].color, fontWeight: 800 }} title={d.validadaEn ? undefined : "Mientras no la valides, sus coches no cuentan como comisionados en el cotejo"}>
              {ESTADO_REJILLA[d.estado].texto}
              {d.validadaEn ? ` el ${new Date(d.validadaEn).toLocaleDateString("es-ES")}` : ""}
            </span>
            <span>
              Hoja <b>{d.totalHoja === null ? "sin leer" : euros(d.totalHoja)}</b> · App <b>{d.totalApp === null ? "—" : euros(d.totalApp)}</b>
            </span>
            <span style={{ fontSize: "0.85rem", color: "var(--text-secondary)" }}>{d.problemas === 0 ? "Todo cuadra" : `${d.problemas} no cuadra(n) · ${d.pendientes} sin decidir · ${d.aparcadas} aparcada(s)`}</span>
            <CalidadLectura lectura={d.lectura} />
            {!corrigiendo && (
              <label style={{ marginLeft: "auto", display: "inline-flex", gap: "6px", alignItems: "center", fontSize: "0.85rem", cursor: "pointer" }}>
                <input type="checkbox" checked={soloProblemas} onChange={(e) => setSoloProblemas(e.target.checked)} />
                Solo lo que no cuadra
              </label>
            )}
          </div>
          {d.estado === "sin_plan" && <p style={{ color: "var(--danger)", margin: 0 }}>No hay plan de comisiones para {nombreMes(d.mes)}: no se puede cruzar.</p>}

          {/* La hoja escaneada a la izquierda y el cruce (o la corrección) a la derecha; en pantallas estrechas, una debajo de la otra */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "14px", minHeight: 0 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: 0, flex: "4 1 340px" }}>
              <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                {Array.from({ length: d.paginas }, (_, i) => (
                  <button key={i} type="button" className={pagina === i + 1 ? "btn btn-primary" : "btn btn-secondary"} style={{ padding: "2px 10px" }} onClick={() => setPagina(i + 1)}>
                    Cara {i + 1}
                  </button>
                ))}
                <span style={{ marginLeft: "auto", display: "inline-flex", gap: "4px", alignItems: "center" }}>
                  <button type="button" className="btn btn-secondary" style={{ padding: "2px 10px" }} onClick={() => setZoom((z) => Math.max(50, z - 25))} title="Alejar">
                    −
                  </button>
                  <span style={{ fontSize: "0.82rem", minWidth: "44px", textAlign: "center" }}>{zoom} %</span>
                  <button type="button" className="btn btn-secondary" style={{ padding: "2px 10px" }} onClick={() => setZoom((z) => Math.min(300, z + 25))} title="Acercar">
                    +
                  </button>
                </span>
              </div>
              <div style={{ ...caja, overflow: "auto", height: alto, minHeight: "300px", background: "#fff" }}>
                {d.paginas > 0 ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/comisiones/rejilla-empresa/pagina?usuario=${usuario}&id=${id}&n=${pagina}`} alt={`Cara ${pagina} de la rejilla escaneada`} style={{ width: `${zoom}%`, display: "block" }} />
                ) : (
                  <p style={{ padding: "12px" }}>No hay imagen de la hoja.</p>
                )}
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: 0, flex: "7 1 460px", height: `calc(${alto} + 36px)`, minHeight: "336px", overflowY: "auto", paddingRight: "4px" }}>
              {corrigiendo ? (
                <CorregirLectura
                  lectura={d.lectura}
                  alGuardar={async (l) => {
                    try {
                      await llamar(`${base}&accion=corregir`, { method: "PUT", cuerpo: l });
                      mostrar("Lectura corregida", "exito");
                      setCorrigiendo(false);
                      recargar();
                    } catch (e) {
                      mostrar(textoError(e), "error");
                    }
                  }}
                />
              ) : (
                // La rejilla antigua solo trae coches con su importe: no hay conceptos, adicionales ni realización
                <>
                {antigua && !d.lineas.some((l) => l.bloque === "total") && (
                  <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--text-secondary)" }}>
                    ℹ️ No hay plan de comisiones en la app para {nombreMes(d.mes)}: se cotejan las matrículas con los coches que debían venir ese mes, pero no los importes.
                  </p>
                )}
                {BLOQUES.filter((b) => (!antigua || b.id === "coches" || b.id === "total") && d.lineas.some((l) => l.bloque === b.id)).map((b) => {
                  const total = d.lineas.filter((l) => l.bloque === b.id);
                  const filas = total.filter((l) => !soloProblemas || l.estado !== "ok");
                  const malas = total.filter((l) => l.estado !== "ok").length;
                  return (
                    <details key={b.id} open={b.id !== "realizacion" || malas > 0} style={{ ...caja, padding: "8px 10px" }}>
                      <summary style={{ cursor: "pointer", fontWeight: 700 }}>
                        {b.titulo}{" "}
                        <span style={{ fontWeight: 600, fontSize: "0.85rem", color: malas ? "var(--warning)" : "var(--success)" }}>
                          {malas ? `· ${malas} no cuadra${malas === 1 ? "" : "n"}` : `· todo cuadra (${total.length})`}
                        </span>
                      </summary>
                      <p style={{ margin: "4px 0 6px", fontSize: "0.8rem", color: "var(--text-secondary)" }}>{b.ayuda}</p>
                      {b.id === "adicionales" && tieneAdicionales && (
                        <button type="button" className="btn btn-secondary" style={{ padding: "2px 10px", fontSize: "0.82rem", marginBottom: "6px" }} onClick={() => void pasarAdicionales()} title="Crea en la app los conceptos del mes de venta de servicios y calidad con los importes de la hoja">
                          ➕ Pasar servicios y calidad a los conceptos del mes
                        </button>
                      )}
                      {b.id === "coches" ? (
                        <>
                          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "6px" }} role="group" aria-label="Filtrar coches">
                            {filtros.map((fc) => {
                              const n = total.filter((l) => fc.cumple(l, d.validaciones[l.clave])).length;
                              const activo = filtroCoches === fc.id;
                              return (
                                <button key={fc.id} type="button" className={activo ? "btn btn-primary" : "btn btn-secondary"} style={{ padding: "2px 10px", fontSize: "0.8rem", opacity: n === 0 && !activo ? 0.55 : 1 }} onClick={() => setFiltroCoches(fc.id)} title={fc.ayuda}>
                                  {fc.texto} <b>{n}</b>
                                </button>
                              );
                            })}
                          </div>
                          <TablaDatos<LineaCruce>
                            id="validar-rejilla-coches"
                            columnas={columnasCoches(decision, antigua)}
                            filas={filas.filter((l) => (filtros.find((fc) => fc.id === filtroCoches) ?? filtros[0]).cumple(l, d.validaciones[l.clave]))}
                            clave={(l) => l.clave}
                            textoExtra={textoBuscable}
                            // Fondo de la fila con un toque del color de la marca (y su borde a la izquierda), para distinguir las marcas de un vistazo
                            estiloFila={(l) => (l.coche?.marcaColor ? { background: `color-mix(in srgb, ${l.coche.marcaColor} 10%, transparent)`, boxShadow: `inset 4px 0 0 ${l.coche.marcaColor}` } : {})}
                            placeholder="Buscar por cualquier dato: matrícula, cliente, vehículo, fecha, SI/NO, estado, nota…"
                            vacio="Ningún coche con este filtro."
                            compacta
                            ordenInicial={{ clave: "estado", asc: true }}
                            alto="none"
                          />
                        </>
                      ) : b.id === "realizacion" ? (
                        <TablaDatos<LineaCruce> id="validar-rejilla-realizacion" columnas={columnasRealizacion} filas={filas} clave={(l) => l.clave} textoExtra={textoBuscable} placeholder="Buscar por cualquier dato…" vacio="Nada que enseñar." compacta alto="none" />
                      ) : (
                        <TablaDatos<LineaCruce> id={`validar-rejilla-${b.id}`} columnas={columnasImportes(decision, b.id === "importes")} filas={filas} clave={(l) => l.clave} textoExtra={textoBuscable} placeholder="Buscar por cualquier dato: concepto, importe, estado, nota…" vacio="Nada que enseñar." compacta ordenInicial={{ clave: "estado", asc: true }} alto="none" />
                      )}
                    </details>
                  );
                })}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ---------------- Filtros rápidos de los coches ---------------- */

type FiltroCoches = "todos" | "problemas" | "falta_hoja" | "falta_app" | "financiado" | "sin_leer" | "sin_decidir" | "aparcados";
type FiltroDef = { id: FiltroCoches; texto: string; ayuda: string; cumple: (l: LineaCruce, v: DetalleRejillaEmpresa["validaciones"][string] | undefined) => boolean };
/** En la rejilla antigua lo que se coteja de cada coche es su importe; en la nueva, la columna «Financiado MFS». */
function filtrosCoches(antigua: boolean): FiltroDef[] {
  if (!antigua) return FILTROS_COCHES;
  return FILTROS_COCHES.map((f) =>
    f.id === "financiado"
      ? { ...f, texto: "💶 Importe distinto", ayuda: "El importe de la hoja no coincide con la comisión del coche en la app" }
      : f.id === "sin_leer"
        ? { ...f, texto: "🟡 Importe sin leer", ayuda: "El OCR no ha podido leer el importe de la fila: míralo en la hoja", cumple: (l: LineaCruce) => l.estado !== "falta_en_hoja" && !!l.coche && (l.coche.importeHoja === null || l.coche.importeHoja === undefined) }
        : f,
  );
}
const FILTROS_COCHES: FiltroDef[] = [
  { id: "todos", texto: "Todos", ayuda: "Todos los coches", cumple: () => true },
  { id: "problemas", texto: "⚠️ No cuadran", ayuda: "Faltan en la hoja, no están en la app o no coincide la financiación", cumple: (l) => l.estado !== "ok" },
  { id: "falta_hoja", texto: "❌ Faltan en la hoja", ayuda: "Cuentan en la app pero la hoja no los trae: te faltaría cobrarlos", cumple: (l) => l.estado === "falta_en_hoja" },
  { id: "falta_app", texto: "❓ No están en la app", ayuda: "Los trae la hoja pero no cuentan en la app este mes", cumple: (l) => l.estado === "falta_en_app" },
  { id: "financiado", texto: "💶 Financiado distinto", ayuda: "La columna «Financiado MFS» no coincide con la app", cumple: (l) => l.estado === "distinto" },
  { id: "sin_leer", texto: "🟡 SI/NO sin leer", ayuda: "El OCR no ha podido leer «Financiado MFS»: compruébalo en la hoja", cumple: (l) => l.estado !== "falta_en_hoja" && !!l.coche && l.coche.financiadoHoja === null },
  { id: "sin_decidir", texto: "⏳ Sin decidir", ayuda: "No cuadran y aún no los has dado por buenos ni aparcado", cumple: (l, v) => l.estado !== "ok" && !v },
  { id: "aparcados", texto: "⏸ Aparcados", ayuda: "Los que has aparcado con una nota", cumple: (_l, v) => v?.decision === "aparcado" },
];

/* ---------------- Columnas de las tablas del cruce ---------------- */

/** Orden de las líneas: primero lo que falta en la hoja, después lo que no coincide, lo que falta en la app y por último lo que cuadra. */
const PRIORIDAD: Record<LineaCruce["estado"], number> = { falta_en_hoja: 0, distinto: 1, falta_en_app: 2, ok: 3 };
const COLOR_ESTADO: Record<LineaCruce["estado"], string> = { ok: "var(--success)", distinto: "var(--warning)", falta_en_hoja: "var(--danger)", falta_en_app: "var(--warning)" };

const colEstado: ColumnaTabla<LineaCruce> = {
  clave: "estado",
  etiqueta: "Estado",
  ayuda: "Cuadra, no coincide, falta en la hoja (te faltaría cobrarlo) o está en la hoja pero no cuenta en la app",
  valor: (l) => PRIORIDAD[l.estado],
  celda: (l) => (
    <span style={{ color: COLOR_ESTADO[l.estado], fontWeight: 700, whiteSpace: "nowrap" }} title={l.detalle ?? TEXTO_ESTADO[l.estado]}>
      {ICONO[l.estado]} {l.estado === "ok" ? "Cuadra" : l.estado === "distinto" ? "No coincide" : l.estado === "falta_en_hoja" ? "Falta en la hoja" : "No está en la app"}
    </span>
  ),
};

const siNo = (v: boolean | null | undefined, vacio = "—") => (v === null || v === undefined ? vacio : v ? "SI" : "NO");

function columnasCoches(decision: (l: LineaCruce) => ReactNode, antigua: boolean): ColumnaTabla<LineaCruce>[] {
  const importe = (n: number | null | undefined) => (n === null || n === undefined ? <span style={{ color: "var(--warning)", fontWeight: 700 }}>Sin leer</span> : euros(n));
  const columnas: ColumnaTabla<LineaCruce>[] = [
    colEstado,
    { clave: "matricula", etiqueta: "Matrícula", valor: (l) => l.coche?.matricula ?? "", celda: (l) => <b>{l.coche?.matricula ?? "—"}</b> },
    { clave: "cliente", etiqueta: "Cliente", ayuda: "El de tu expediente; si no está en la app, el que pone la hoja", valor: (l) => l.coche?.clienteApp ?? l.coche?.clienteHoja ?? "" },
    { clave: "cliente_hoja", etiqueta: "Cliente en la hoja", ayuda: "Tal como lo pone la hoja (la empresa corta los nombres largos)", valor: (l) => l.coche?.clienteHoja ?? "", oculta: true },
    {
      clave: "vehiculo",
      etiqueta: "Vehículo",
      ayuda: "El de tu expediente (si no está en la app, el que pone la hoja), en una cápsula del color de la marca como en la lista de expedientes",
      valor: (l) => l.coche?.vehiculoApp ?? l.coche?.vehiculoHoja ?? "",
      celda: (l) => <EtiquetaMarca texto={l.coche?.vehiculoApp ?? l.coche?.vehiculoHoja} color={l.coche?.marcaColor} />,
    },
    { clave: "vehiculo_hoja", etiqueta: "Vehículo en la hoja", valor: (l) => l.coche?.vehiculoHoja ?? "", celda: (l) => <EtiquetaMarca texto={l.coche?.vehiculoHoja} color={l.coche?.marcaColor} />, oculta: true },
    { clave: "fecha", etiqueta: "Fecha (hoja)", ayuda: "Fecha que pone la hoja", oculta: true, valor: (l) => (l.coche?.fechaHoja ?? "").split("/").reverse().join(""), celda: (l) => l.coche?.fechaHoja ?? "—" },
    {
      clave: "fin_hoja",
      etiqueta: "Financiado (hoja)",
      ayuda: "Columna «Financiado MFS» de la hoja",
      valor: (l) => siNo(l.coche?.financiadoHoja, "sin leer"),
      celda: (l) => {
        const v = l.coche?.financiadoHoja;
        const sinLeer = (v === null || v === undefined) && l.estado !== "falta_en_hoja";
        return <span style={{ color: sinLeer ? "var(--warning)" : undefined, fontWeight: sinLeer ? 700 : undefined }} title={sinLeer ? "El OCR no ha podido leerlo: míralo en la hoja y corrígelo en «Corregir lo leído»" : undefined}>{sinLeer ? "Sin leer" : siNo(v)}</span>;
      },
      alinear: "center",
    },
    { clave: "fin_app", etiqueta: "Financiado (app)", ayuda: "Si en la app el coche está financiado en este mes", valor: (l) => siNo(l.coche?.financiadoApp), alinear: "center" },
    { clave: "decision", etiqueta: "Decisión", ayuda: "En lo que no cuadra: darlo por bueno o aparcarlo con una nota", valor: (l) => l.estado, celda: decision },
  ];
  if (!antigua) return columnas;
  // Rejilla antigua: en vez de la financiación, el importe de cada coche en la hoja y en la app
  const deImporte: ColumnaTabla<LineaCruce>[] = [
    { clave: "imp_hoja", etiqueta: "Importe hoja", ayuda: "Importe de la fila en la hoja", valor: (l) => l.coche?.importeHoja ?? -1, celda: (l) => (l.estado === "falta_en_hoja" ? "—" : importe(l.coche?.importeHoja)), alinear: "right" },
    { clave: "imp_app", etiqueta: "Importe app", ayuda: "Comisión del coche en la app (sin financiación ni bonus)", valor: (l) => l.coche?.importeApp ?? -1, celda: (l) => (l.estado === "falta_en_app" || l.coche?.importeApp === null || l.coche?.importeApp === undefined ? <span style={{ color: "var(--text-muted)" }} title={l.estado === "falta_en_app" ? undefined : "No hay plan de comisiones ese mes: la app no sabe la comisión del coche"}>—</span> : euros(l.coche.importeApp)), alinear: "right" },
    { clave: "dif", etiqueta: "Diferencia", ayuda: "Hoja menos app", valor: (l) => l.diferencia ?? 0, celda: (l) => (l.diferencia ? <b style={{ color: "var(--danger)" }}>{l.diferencia > 0 ? "+" : ""}{euros(l.diferencia)}</b> : <span style={{ color: "var(--text-muted)" }}>—</span>), alinear: "right" },
  ];
  const sinFinanciado = columnas.filter((c) => c.clave !== "fin_hoja" && c.clave !== "fin_app" && c.clave !== "decision");
  return [...sinFinanciado, ...deImporte, columnas[columnas.length - 1]];
}

function columnasImportes(decision: (l: LineaCruce) => ReactNode, conUnidades: boolean): ColumnaTabla<LineaCruce>[] {
  const uds = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
  const columnas: ColumnaTabla<LineaCruce>[] = [
    colEstado,
    { clave: "concepto", etiqueta: "Concepto", valor: (l) => l.titulo, celda: (l) => <b>{l.titulo}</b> },
    { clave: "uds_hoja", etiqueta: "Uds. hoja", valor: (l) => l.importe?.unidadesHoja ?? -1, celda: (l) => uds(l.importe?.unidadesHoja), alinear: "right" },
    { clave: "imp_hoja", etiqueta: "Importe hoja", valor: (l) => l.importe?.hoja ?? -1, celda: (l) => (l.importe?.hoja === null || l.importe?.hoja === undefined ? <span style={{ color: "var(--text-muted)" }}>{l.hoja}</span> : euros(l.importe.hoja)), alinear: "right" },
    { clave: "uds_app", etiqueta: "Uds. app", valor: (l) => l.importe?.unidadesApp ?? -1, celda: (l) => uds(l.importe?.unidadesApp), alinear: "right" },
    { clave: "imp_app", etiqueta: "Importe app", valor: (l) => l.importe?.app ?? 0, celda: (l) => euros(l.importe?.app ?? 0), alinear: "right" },
    {
      clave: "diferencia",
      etiqueta: "Diferencia",
      ayuda: "Hoja menos app: positivo = la hoja paga más que lo que calcula la app",
      valor: (l) => l.diferencia ?? 0,
      celda: (l) => (l.diferencia ? <b style={{ color: "var(--danger)" }}>{l.diferencia > 0 ? "+" : ""}{euros(l.diferencia)}</b> : <span style={{ color: "var(--text-muted)" }}>—</span>),
      alinear: "right",
    },
    { clave: "decision", etiqueta: "Decisión", ayuda: "En lo que no cuadra: darlo por bueno o aparcarlo con una nota", valor: (l) => l.estado, celda: decision },
  ];
  // Los adicionales y el total no van por unidades
  return conUnidades ? columnas : columnas.filter((c) => c.clave !== "uds_hoja" && c.clave !== "uds_app");
}

const columnasRealizacion: ColumnaTabla<LineaCruce>[] = [
  colEstado,
  { clave: "dato", etiqueta: "Dato", valor: (l) => l.titulo, celda: (l) => <b>{l.titulo}</b> },
  { clave: "hoja", etiqueta: "Hoja", valor: (l) => l.hoja, alinear: "right" },
  { clave: "app", etiqueta: "App", valor: (l) => l.app, alinear: "right" },
];

/** Qué se ha decidido en una línea que no cuadra, o los botones para decidirlo. */
function Decision({
  l,
  v,
  nota,
  setNota,
  validar,
}: {
  l: LineaCruce;
  v: DetalleRejillaEmpresa["validaciones"][string] | undefined;
  nota: string | null;
  setNota: (t: string | null) => void;
  validar: (clave: string, decision: "correcto" | "aparcado" | null, nota?: string) => Promise<void>;
}) {
  if (l.estado === "ok") return <span style={{ color: "var(--text-muted)" }}>—</span>;
  const boton: CSSProperties = { padding: "1px 8px", fontSize: "0.78rem", whiteSpace: "nowrap" };
  if (v)
    return (
      <span style={{ display: "inline-flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
        <b style={{ color: v.decision === "correcto" ? "var(--success)" : "var(--primary)", whiteSpace: "nowrap" }}>{v.decision === "correcto" ? "✓ Dado por bueno" : "⏸ Aparcado"}</b>
        {v.nota && <i style={{ fontSize: "0.8rem" }}>«{v.nota}»</i>}
        <button type="button" className="btn btn-secondary" style={boton} onClick={() => void validar(l.clave, null)}>
          Deshacer
        </button>
      </span>
    );
  if (nota !== null)
    return (
      <span style={{ display: "inline-flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
        <input className="form-input" autoFocus value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Qué falta o qué reclamar…" style={{ minWidth: "160px", padding: "2px 8px" }} />
        <button type="button" className="btn btn-primary" style={boton} onClick={() => void validar(l.clave, "aparcado", nota)}>
          Aparcar
        </button>
        <button type="button" className="btn btn-secondary" style={boton} onClick={() => setNota(null)}>
          Cancelar
        </button>
      </span>
    );
  return (
    <span style={{ display: "inline-flex", gap: "6px", flexWrap: "wrap" }}>
      <button type="button" className="btn btn-secondary" style={boton} onClick={() => void validar(l.clave, "correcto")} title="La diferencia está justificada: la doy por buena">
        ✓ Correcto
      </button>
      <button type="button" className="btn btn-secondary" style={boton} onClick={() => setNota("")} title="Lo dejo pendiente con una nota para revisarlo o reclamarlo">
        ⏸ Aparcar
      </button>
    </span>
  );
}

/** Corrige lo que el OCR haya leído mal: matrículas, financiado, unidades e importes de cada concepto y el total. */
function CorregirLectura({ lectura, alGuardar }: { lectura: LecturaEmpresa; alGuardar: (l: LecturaEmpresa) => Promise<void> }) {
  const [l, setL] = useState<LecturaEmpresa>(lectura);
  const setCoche = (i: number, c: Partial<LecturaEmpresa["coches"][number]>) => setL((x) => ({ ...x, coches: x.coches.map((y, j) => (j === i ? { ...y, ...c } : y)) }));
  const setConcepto = (clave: string, c: Partial<LecturaEmpresa["conceptos"][number]>) => setL((x) => ({ ...x, conceptos: x.conceptos.map((y) => (y.clave === clave ? { ...y, ...c } : y)) }));
  const celda: CSSProperties = { padding: "3px 6px", borderBottom: "1px solid var(--border-light)" };
  // La rejilla antigua solo tiene matrícula e importe por fila
  const antigua = l.formato === "antiguo";
  const guardar = () => {
    const coches = l.coches.filter((c) => c.matricula.trim());
    // En la antigua, el total es la suma de los importes de las filas
    const total = antigua ? (coches.some((c) => c.importe !== null && c.importe !== undefined) ? coches.reduce((t, c) => t + (c.importe ?? 0), 0) : null) : l.total;
    void alGuardar({ ...l, coches, total });
  };
  if (antigua)
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--text-secondary)" }}>Rejilla antigua: corrige las matrículas y el importe de cada fila mirando la hoja de la izquierda. Lo leído por OCR se guarda aparte.</p>
        <table style={{ width: "100%", maxWidth: "460px", borderCollapse: "collapse", fontSize: "0.85rem" }}>
          <thead>
            <tr>
              <th style={celda}>Matrícula</th>
              <th style={celda} title="Columna «IMPORTE» de la fila">Importe</th>
              <th style={celda} />
            </tr>
          </thead>
          <tbody>
            {l.coches.map((c, i) => (
              <tr key={i}>
                <td style={celda}>
                  <input className="form-input" value={c.matricula} onChange={(e) => setCoche(i, { matricula: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} style={{ width: "110px", padding: "2px 6px" }} aria-label="Matrícula" />
                </td>
                <td style={celda}>
                  <InputCentesimas valor={c.importe ?? null} vacioEsNulo onChange={(v) => setCoche(i, { importe: v })} sufijo="€" />
                </td>
                <td style={celda}>
                  <button type="button" className="btn btn-secondary" style={{ padding: "0 6px" }} onClick={() => setL((x) => ({ ...x, coches: x.coches.filter((_, j) => j !== i) }))} title="Quitar (no está en la hoja)">
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button type="button" className="btn btn-secondary" style={{ padding: "2px 10px" }} onClick={() => setL((x) => ({ ...x, coches: [...x.coches, { matricula: "", clase: null, marcaModelo: "", fecha: null, cliente: "", financiado: null, importe: null }] }))}>
            + Añadir matrícula que no se ha leído
          </button>
          <button type="button" className="btn btn-primary" onClick={guardar}>
            💾 Guardar correcciones
          </button>
        </div>
      </div>
    );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--text-secondary)" }}>Corrige lo que no se haya leído bien mirando la hoja de la izquierda. Lo leído por OCR se guarda aparte.</p>
      <div>
        <h5 style={{ margin: "0 0 6px" }}>Coches que computan ({l.coches.length})</h5>
        <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
          <thead>
            <tr>
              <th style={celda}>Matrícula</th>
              <th style={celda} title="Columna «Financiado MFS» de la hoja">Financiado MFS</th>
              <th style={celda} title="Nuevo (VN) o usado (VO), como pone la hoja">VN / VO</th>
              <th style={celda} title="Marca · modelo, como pone la hoja">Vehículo</th>
              <th style={celda} title="Fecha que pone la hoja (dd/mm/aaaa)">Fecha</th>
              <th style={celda} title="Cliente tal como sale en la hoja (la empresa corta los nombres largos)">Cliente</th>
              <th style={celda} />
            </tr>
          </thead>
          <tbody>
            {l.coches.map((c, i) => (
              <tr key={i}>
                <td style={celda}>
                  <input className="form-input" value={c.matricula} onChange={(e) => setCoche(i, { matricula: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} style={{ width: "95px", padding: "2px 6px" }} aria-label="Matrícula" />
                </td>
                <td style={celda}>
                  <select className="form-input" value={c.financiado === null ? "" : c.financiado ? "si" : "no"} onChange={(e) => setCoche(i, { financiado: e.target.value === "" ? null : e.target.value === "si" })} style={{ width: "auto", padding: "2px 6px" }} aria-label="Financiado">
                    <option value="">Sin leer</option>
                    <option value="si">SI</option>
                    <option value="no">NO</option>
                  </select>
                </td>
                <td style={celda}>
                  <select className="form-input" value={c.clase ?? ""} onChange={(e) => setCoche(i, { clase: e.target.value === "VO" ? "VO" : e.target.value === "VN" ? "VN" : null })} style={{ width: "auto", padding: "2px 6px" }} aria-label="VN o VO">
                    <option value="">—</option>
                    <option value="VN">VN</option>
                    <option value="VO">VO</option>
                  </select>
                </td>
                <td style={celda}>
                  <input className="form-input" value={c.marcaModelo} onChange={(e) => setCoche(i, { marcaModelo: e.target.value })} style={{ minWidth: "130px", padding: "2px 6px" }} aria-label="Vehículo" />
                </td>
                <td style={celda}>
                  <input className="form-input" value={c.fecha ?? ""} onChange={(e) => setCoche(i, { fecha: e.target.value.trim() || null })} placeholder="dd/mm/aaaa" style={{ width: "105px", padding: "2px 6px" }} aria-label="Fecha" />
                </td>
                <td style={celda}>
                  <input className="form-input" value={c.cliente} onChange={(e) => setCoche(i, { cliente: e.target.value })} style={{ minWidth: "200px", padding: "2px 6px" }} aria-label="Cliente" />
                </td>
                <td style={celda}>
                  <button type="button" className="btn btn-secondary" style={{ padding: "0 6px" }} onClick={() => setL((x) => ({ ...x, coches: x.coches.filter((_, j) => j !== i) }))} title="Quitar (no está en la hoja)">
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <button type="button" className="btn btn-secondary" style={{ marginTop: "6px", padding: "2px 10px" }} onClick={() => setL((x) => ({ ...x, coches: [...x.coches, { matricula: "", clase: "VN", marcaModelo: "(añadida a mano)", fecha: null, cliente: "", financiado: null }] }))}>
          + Añadir coche que no se ha leído
        </button>
      </div>
      <div>
        <h5 style={{ margin: "0 0 6px" }}>Conceptos</h5>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
          <tbody>
            {CONCEPTOS_EMPRESA.map((def) => {
              const c = l.conceptos.find((x) => x.clave === def.clave);
              return (
                <tr key={def.clave}>
                  <td style={celda}>{def.etiqueta}</td>
                  <td style={celda}>
                    {def.porUnidad && (
                      <input className="form-input" type="number" min={0} value={c?.unidades ?? ""} onChange={(e) => setConcepto(def.clave, { unidades: e.target.value === "" ? null : Number(e.target.value) })} style={{ width: "70px", padding: "2px 6px" }} aria-label="Unidades" />
                    )}
                  </td>
                  <td style={celda}>
                    <InputCentesimas valor={c?.importe ?? null} vacioEsNulo onChange={(v) => setConcepto(def.clave, { importe: v })} sufijo="€" />
                  </td>
                </tr>
              );
            })}
            <tr>
              <td style={{ ...celda, fontWeight: 700 }}>TOTAL A PERCIBIR</td>
              <td style={celda} />
              <td style={celda}>
                <InputCentesimas valor={l.total} vacioEsNulo onChange={(v) => setL((x) => ({ ...x, total: v }))} sufijo="€" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div>
        <h5 style={{ margin: "0 0 6px" }}>Detalle de acciones y calidad (cara 2)</h5>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
          <tbody>
            {l.acciones.map((a, i) => (
              <tr key={i}>
                <td style={celda}>
                  <input className="form-input" value={a.concepto} onChange={(e) => setL((x) => ({ ...x, acciones: x.acciones.map((y, j) => (j === i ? { ...y, concepto: e.target.value } : y)) }))} style={{ width: "100%", padding: "2px 6px" }} aria-label="Concepto de la acción" />
                </td>
                <td style={celda}>
                  <InputCentesimas valor={a.importe} vacioEsNulo onChange={(v) => setL((x) => ({ ...x, acciones: x.acciones.map((y, j) => (j === i ? { ...y, importe: v } : y)) }))} sufijo="€" />
                </td>
                <td style={celda}>
                  <button type="button" className="btn btn-secondary" style={{ padding: "0 6px" }} onClick={() => setL((x) => ({ ...x, acciones: x.acciones.filter((_, j) => j !== i) }))} title="Quitar">
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button type="button" className="btn btn-secondary" style={{ marginTop: "6px", padding: "2px 10px" }} onClick={() => setL((x) => ({ ...x, acciones: [...x.acciones, { concepto: "", importe: null }] }))}>
          + Añadir acción o calidad
        </button>
      </div>
      <div>
        <h5 style={{ margin: "0 0 6px" }}>Realización del mes</h5>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "6px 16px", fontSize: "0.85rem" }}>
          {(
            [
              ["renault", "VN Renault matriculados"],
              ["dacia", "VN Dacia matriculados"],
              ["vo", "VO vendidos"],
              ["financiadas", "Financiadas MFS"],
              ["ventasBase", "Ventas base TI"],
            ] as const
          ).map(([k, etiqueta]) => (
            <label key={k} style={{ display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "center" }}>
              {etiqueta}
              <input className="form-input" type="number" min={0} value={l.realizacion[k] ?? ""} onChange={(e) => setL((x) => ({ ...x, realizacion: { ...x.realizacion, [k]: e.target.value === "" ? null : Number(e.target.value) } }))} style={{ width: "70px", padding: "2px 6px" }} />
            </label>
          ))}
          <label style={{ display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "center" }} title="En %, con un decimal (92,9)">
            TI total (%)
            <InputCentesimas valor={l.realizacion.tiTotal === null ? null : l.realizacion.tiTotal * 10} vacioEsNulo onChange={(v) => setL((x) => ({ ...x, realizacion: { ...x.realizacion, tiTotal: v === null ? null : Math.round(v / 10) } }))} sufijo="%" />
          </label>
          <label style={{ display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "center" }} title="Escalón respecto a X: -1 es X−1, 0 es X, 2 es X+2">
            Escalón (X…)
            <input className="form-input" type="number" min={-10} max={10} value={l.realizacion.escalon ?? ""} onChange={(e) => setL((x) => ({ ...x, realizacion: { ...x.realizacion, escalon: e.target.value === "" ? null : Number(e.target.value) } }))} style={{ width: "70px", padding: "2px 6px" }} />
          </label>
        </div>
      </div>
      <div>
        <button type="button" className="btn btn-primary" onClick={guardar}>
          💾 Guardar correcciones
        </button>
      </div>
    </div>
  );
}

/** Qué ha conseguido leer el OCR de la hoja, para saber de un vistazo si hay que mirar algo a mano. */
function CalidadLectura({ lectura }: { lectura: LecturaEmpresa }) {
  const coches = lectura.coches.length;
  if (lectura.formato === "antiguo") {
    const sinImporte = lectura.coches.filter((c) => c.importe === null || c.importe === undefined).length;
    return (
      <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", padding: "0 2px" }}>
        📄 <b>Rejilla antigua</b> (Resultado PROPIO) · 📖 Leído: <b>{coches} matrículas</b> con su importe
        {sinImporte > 0 ? <span style={{ color: "var(--warning)" }}> · Revisa: {sinImporte} sin importe leído</span> : <span style={{ color: "var(--success)" }}> · todo leído</span>}
      </div>
    );
  }
  const sinFin = lectura.coches.filter((c) => c.financiado === null).length;
  // Una casilla vacía en un concepto sin unidades (regularización, otros…) es que no hay nada: cuenta como leída
  const conceptos = lectura.conceptos.filter((c) => c.importe !== null || !CONCEPTOS_EMPRESA.find((d) => d.clave === c.clave)?.porUnidad).length;
  const avisos = [sinFin > 0 ? `${sinFin} coche${sinFin === 1 ? "" : "s"} con el SI/NO de «Financiado» sin leer` : null, lectura.total === null ? "el total sin leer" : null, lectura.mes === null ? "el mes sin leer" : null].filter(Boolean);
  return (
    <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", padding: "0 2px" }} title="Lo que el OCR ha leído de la hoja escaneada. Lo que no se haya podido leer se corrige en «Corregir lo leído», mirando la hoja.">
      🧾 <b>Rejilla nueva</b> · 📖 Leído: <b>{coches} coches</b> · <b>{conceptos} de {lectura.conceptos.length} conceptos</b>{lectura.total !== null ? " · total" : ""}
      {avisos.length > 0 ? <span style={{ color: "var(--warning)" }}> · Revisa: {avisos.join(", ")}</span> : <span style={{ color: "var(--success)" }}> · todo leído</span>}
    </div>
  );
}

