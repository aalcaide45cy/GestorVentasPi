"use client";

import { useEffect, useState } from "react";

/**
 * Un PDF guardado, enseñado página a página como imágenes que dibuja el servidor. No usa el visor de PDF del navegador, así que se ve igual
 * en cualquier equipo (aunque Chrome esté configurado para descargar los PDF, en el móvil o con el tamaño de página cambiado). Las fotos
 * guardadas como «pedido» se enseñan tal cual.
 */
export default function PaginasPdf({ id, nombre, alto }: { id: number; nombre: string; alto: string }) {
  const [estado, setEstado] = useState<{ total: number } | "cargando" | "imagen" | "error">("cargando");

  useEffect(() => {
    let vivo = true;
    fetch(`/api/adjuntos?id=${id}&paginas=1`, { credentials: "same-origin" })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        // Si no es un PDF, la respuesta es el propio fichero (una foto)
        if (!(r.headers.get("content-type") ?? "").includes("application/json")) return "imagen" as const;
        return ((await r.json()) as { data: { total: number } }).data;
      })
      .then((r) => vivo && setEstado(r))
      .catch(() => vivo && setEstado("error"));
    return () => {
      vivo = false;
    };
  }, [id]);

  return (
    <div style={{ width: "100%", height: alto, flexShrink: 0, overflow: "auto", border: "1px solid var(--border-light)", borderRadius: "var(--radius-sm)", background: "#6b7280", display: "flex", flexDirection: "column", gap: "10px", padding: "10px" }}>
      {estado === "cargando" && <p style={{ margin: "auto", color: "#fff" }}>Cargando el documento…</p>}
      {estado === "error" && (
        <p style={{ margin: "auto", color: "#fff", textAlign: "center" }}>
          No se puede dibujar el documento aquí.{" "}
          <a href={`/api/adjuntos?id=${id}`} target="_blank" rel="noreferrer" style={{ color: "#fff", fontWeight: 700 }}>
            Ábrelo en otra pestaña
          </a>
        </p>
      )}
      {estado === "imagen" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/adjuntos?id=${id}`} alt={nombre} style={{ width: "100%", height: "auto" }} />
      )}
      {typeof estado === "object" &&
        Array.from({ length: estado.total }, (_, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={`/api/adjuntos?id=${id}&pagina=${i + 1}`} alt={`${nombre}, página ${i + 1} de ${estado.total}`} loading="lazy" style={{ width: "100%", height: "auto", background: "#fff", minHeight: "200px", flexShrink: 0 }} />
        ))}
    </div>
  );
}
