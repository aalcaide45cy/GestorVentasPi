"use client";

import AjustesSeguroWhatsapp from "@/components/admin/AjustesSeguroWhatsapp";
import PlantillaWhatsapp from "@/components/admin/PlantillaWhatsapp";
import PlantillaWhatsappTiempos from "@/components/admin/PlantillaWhatsappTiempos";

/** Pestaña «WhatsApp» de Correo: las plantillas de los mensajes de WhatsApp que preparan los botones de la lista de expedientes. */
export default function PanelWhatsapp() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <p style={{ color: "var(--text-secondary)", fontSize: "0.88rem", margin: 0 }}>
        Textos de los WhatsApp que preparan los botones de la lista de expedientes. El envío siempre lo pulsas tú en WhatsApp.
      </p>
      <PlantillaWhatsappTiempos />
      <PlantillaWhatsapp />
      <AjustesSeguroWhatsapp />
    </div>
  );
}
