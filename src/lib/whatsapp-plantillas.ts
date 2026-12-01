"use client";

import { useCallback } from "react";
import { usePreferencia } from "@/lib/preferencias";
import { CLAVE_PLANTILLA_WHATSAPP, PLANTILLA_TIEMPOS, PLANTILLA_TIEMPOS_RETRASO, PLANTILLA_WHATSAPP } from "@/lib/whatsapp";

/**
 * Las plantillas de WhatsApp de la lista de expedientes (Correo › WhatsApp). Cada una dice para qué botón es (`uso`) y, en las de tiempos de entrega,
 * cuándo se usa (`condicion`): siempre o solo cuando hay riesgo de retraso. Se guardan como una lista en las preferencias (viajan entre equipos).
 */
export type UsoPlantillaWa = "matricula" | "tiempos";
export type CondicionPlantillaWa = "siempre" | "retraso";

export interface PlantillaWa {
  id: string;
  nombre: string;
  uso: UsoPlantillaWa;
  /** Solo en las de tiempos: «retraso» = se propone cuando la fecha final queda cerca o pasa de la acordada. */
  condicion: CondicionPlantillaWa;
  texto: string;
}

export const CLAVE_PLANTILLAS_WA = "exp-whatsapp-plantillas";
/** Días de margen de la regla de retraso (se cambia en la pestaña WhatsApp de Correo). */
export const CLAVE_MARGEN_RETRASO = "exp-whatsapp-tiempos-margen";

export const USOS_WA: { id: UsoPlantillaWa; nombre: string; ayuda: string }[] = [
  { id: "matricula", nombre: "💬 Botón de matriculación", ayuda: "Campos: {nombre}, {matricula}, {fecha_matricula}, {bastidor}, {dia}, {hora}. Lo que va entre [retoma] y [/retoma] solo sale si el cliente entrega un vehículo." },
  { id: "tiempos", nombre: "🚗 Botón del coche (tiempos de entrega)", ayuda: "Campos: {cliente} (opcional), {desde} (Fecha Probable Disponibilidad), {hasta} (primer «max») y {acordada} (fecha de entrega acordada con el cliente)." },
];

/** Las de origen; la de matriculación recoge el texto que ya se hubiera personalizado antes de existir esta lista. */
export function plantillasDeOrigen(textoMatriculaAnterior: string | null): PlantillaWa[] {
  return [
    { id: "origen-tiempos", nombre: "Tiempos de entrega", uso: "tiempos", condicion: "siempre", texto: PLANTILLA_TIEMPOS },
    { id: "origen-tiempos-retraso", nombre: "Tiempos de entrega con retrasos", uso: "tiempos", condicion: "retraso", texto: PLANTILLA_TIEMPOS_RETRASO },
    { id: "origen-matricula", nombre: "Matriculación y entrega", uso: "matricula", condicion: "siempre", texto: textoMatriculaAnterior?.trim() ? textoMatriculaAnterior : PLANTILLA_WHATSAPP },
  ];
}

function leerLista(guardado: string | null, anterior: string | null): PlantillaWa[] {
  if (guardado) {
    try {
      const j = JSON.parse(guardado) as Partial<PlantillaWa>[];
      if (Array.isArray(j))
        return j.flatMap((p) =>
          p && typeof p.id === "string" && typeof p.texto === "string" && (p.uso === "matricula" || p.uso === "tiempos")
            ? [{ id: p.id, nombre: typeof p.nombre === "string" ? p.nombre : "Sin nombre", uso: p.uso, condicion: p.condicion === "retraso" ? "retraso" : "siempre", texto: p.texto } satisfies PlantillaWa]
            : [],
        );
    } catch {
      /* lista estropeada: se vuelve a las de origen */
    }
  }
  return plantillasDeOrigen(anterior);
}

export const idNuevoWa = (): string => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** La lista de plantillas (las de origen mientras no se haya cambiado nada) y cómo guardarla. */
export function usePlantillasWa(): [PlantillaWa[], (nueva: PlantillaWa[]) => void] {
  const [guardado, fijar] = usePreferencia(CLAVE_PLANTILLAS_WA);
  const [anterior] = usePreferencia(CLAVE_PLANTILLA_WHATSAPP);
  const lista = leerLista(guardado, anterior);
  const guardar = useCallback((nueva: PlantillaWa[]) => fijar(JSON.stringify(nueva)), [fijar]);
  return [lista, guardar];
}

/** Días de margen de la regla de retraso. */
export function leerMargenRetraso(guardado: string | null): number {
  const n = Number(guardado);
  return guardado !== null && guardado !== "" && Number.isInteger(n) && n >= 0 && n <= 365 ? n : 7;
}

/** Cuál se propone: la de retraso si hay riesgo (y existe), si no la «siempre»; en su defecto la primera del mismo uso. */
export function plantillaPropuesta(lista: PlantillaWa[], uso: UsoPlantillaWa, retraso: boolean | null): PlantillaWa | undefined {
  const delUso = lista.filter((p) => p.uso === uso);
  if (uso === "tiempos" && retraso) return delUso.find((p) => p.condicion === "retraso") ?? delUso.find((p) => p.condicion === "siempre") ?? delUso[0];
  return delUso.find((p) => p.condicion === "siempre") ?? delUso[0];
}
