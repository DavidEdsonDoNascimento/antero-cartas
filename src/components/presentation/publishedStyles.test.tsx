/**
 * Os cinco estilos publicados não mudam (D81, fundação dos temas comemorativos).
 *
 * `__fixtures__/style-{id}.html` foi gravado com o código da master ANTES da
 * fundação: cena, envelope (com "Para Ana") e cada efeito permitido. Com o
 * mesmo CSS, HTML idêntico = pixels idênticos (mesmo raciocínio de
 * `envelopeArt.test.tsx`). Se uma mudança INTENCIONAL num estilo publicado for
 * aprovada, regenere a fixture no mesmo commit e explique no PR; se a mudança
 * for grande, o registro manda criar um id novo (cartas pagas guardam o id).
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import { getPreset, type PresentationId } from "@/content/presentation/presets";
import { Scene } from "./Scene";
import { Envelope } from "./Envelope";
import { EffectsLayer } from "./EffectsLayer";

const PUBLISHED: PresentationId[] = ["papel-luz", "romantico", "noturno", "floral", "delicado"];

/** Uma tag por linha: o diff de uma falha aponta o elemento que mudou. */
const lines = (html: string) => html.replace(/></g, ">\n<") + "\n";

function render(id: PresentationId): string {
  const preset = getPreset(id);
  const parts = [
    "<!-- scene -->\n" + lines(renderToStaticMarkup(<Scene style={id} uid="c" fixed />)),
    "<!-- envelope -->\n" +
      lines(renderToStaticMarkup(<Envelope palette={preset.envelope} uid="c-env" label="Para Ana" />)),
  ];
  for (const effect of preset.effects.allowed) {
    parts.push(
      `<!-- effect:${effect} -->\n` +
        lines(renderToStaticMarkup(<EffectsLayer effect={effect} style={id} uid="fx" play />)),
    );
  }
  return parts.join("");
}

describe.each(PUBLISHED)("estilo publicado %s", (id) => {
  it("cena, envelope e efeitos geram exatamente o HTML gravado antes da fundação", () => {
    const before = readFileSync(`src/components/presentation/__fixtures__/style-${id}.html`, "utf8");
    expect(render(id)).toBe(before);
  });
});
