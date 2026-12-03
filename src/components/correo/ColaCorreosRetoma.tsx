"use client";

import { useState } from "react";
import type { EntregadoConRetoma } from "@/lib/servicios/completar-datos";
import { CAMPO_RETOMA } from "@/lib/correo";
import ModalCorreo from "./ModalCorreo";

/** Clave con la que se recuerda la plantilla elegida para este correo (se recuerda por separado de los botones de las fechas). */
export const CLAVE_CORREO_RETOMA = CAMPO_RETOMA;

/**
 * Cola de correos para los expedientes con retoma que el listado de la intranet acaba de pasar a Post-venta: un modal de correo por
 * expediente, uno detrás de otro. Se elige la plantilla (se recuerda para el siguiente); «Saltar» pasa al siguiente sin enviar.
 */
export default function ColaCorreosRetoma({
  lista,
  alTerminar,
}: {
  lista: EntregadoConRetoma[];
  alTerminar: () => void;
}) {
  const [i, setI] = useState(0);
  const actual = lista[i];
  if (!actual) return null;
  const siguiente = () => {
    if (i + 1 >= lista.length) alTerminar();
    else setI(i + 1);
  };
  const coche = [actual.retoma_vehiculo, actual.retoma_matricula]
    .filter(Boolean)
    .join(" · ");
  return (
    <ModalCorreo
      key={actual.id_expediente}
      correo={null}
      inicial={{
        id_expediente: actual.id_expediente,
        clave: CLAVE_CORREO_RETOMA,
        cliente: actual.cliente,
        titulo: `Correo de retoma (${i + 1} de ${lista.length})`,
        aviso: `${actual.cliente}: el listado ha pasado el expediente a Post-venta y deja un coche de retoma${coche ? ` (${coche})` : ""}. Elige una plantilla y envía el correo, o salta este.`,
      }}
      alCerrar={siguiente}
      alGuardar={siguiente}
      textoCancelar={lista.length > 1 && i + 1 < lista.length ? "Saltar" : "Cerrar sin enviar"}
      extraPie={
        i + 1 < lista.length ? (
          <button type="button" className="btn btn-secondary" onClick={alTerminar}>
            Saltar todos
          </button>
        ) : undefined
      }
    />
  );
}
