/**
 * O que cada estilo põe na frente do envelope: o "Para Ana" escrito à mão
 * (estilos publicados) ou um enfeite que leva o nome (Natal: fita, laço e
 * etiqueta). Os pontos que montam um envelope fechado (`/c/[slug]` e a prévia
 * "Ver como vai abrir") espalham o resultado nas props do `Envelope`:
 *
 *   <Envelope palette={...} uid="c-env" {...envelopeFront(preset.id, "c-env", label)} />
 *
 * Para os cinco estilos publicados o retorno é só `{ label }`: as props, e o
 * HTML, são exatamente as de antes.
 */
import type { ReactNode } from "react";
import type { PresentationId } from "@/content/presentation/presets";
import { GiftWrap } from "./GiftWrap";

export function envelopeFront(
  style: PresentationId,
  uid: string,
  label: string,
): { label?: string; dressing?: ReactNode } {
  if (style === "natal-laco") return { dressing: <GiftWrap uid={`${uid}-wrap`} label={label} /> };
  return { label };
}
