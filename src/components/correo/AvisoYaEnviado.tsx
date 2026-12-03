"use client";

import type { ReactNode } from "react";

/** «12/11/2026 a las 10:32» */
export const fechaHoraEnvio = (iso: string): string => {
  const d = new Date(iso);
  const fecha = d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });
  const hora = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  return `${fecha} a las ${hora}`;
};

/** Franja de aviso arriba de las ventanas de envío: «ya se envió» (verde) o «hay uno en la cola» (amarillo), para no repetir sin querer. */
export default function AvisoYaEnviado({
  tono = "exito",
  children,
  detalle,
}: {
  tono?: "exito" | "aviso";
  children: ReactNode;
  detalle?: ReactNode;
}) {
  const color = tono === "exito" ? "var(--success)" : "var(--warning)";
  return (
    <div
      role="status"
      style={{
        padding: "8px 12px",
        borderLeft: `4px solid ${color}`,
        background: "var(--bg-card)",
        borderRadius: "var(--radius-sm)",
        fontSize: "0.9rem",
        display: "flex",
        flexDirection: "column",
        gap: "2px",
      }}
    >
      <strong style={{ color }}>{children}</strong>
      {detalle && <span style={{ fontSize: "0.84rem", color: "var(--text-secondary)" }}>{detalle}</span>}
    </div>
  );
}
