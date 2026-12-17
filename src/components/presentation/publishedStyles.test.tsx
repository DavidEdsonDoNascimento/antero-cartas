/**
 * Os cinco estilos publicados não mudam (D81, fundação dos temas comemorativos).
 *
 * `__fixtures__/style-{id}.html` foi gravado com o código da master ANTES da
 * fundação: cena, envelope (com "Para Ana") e cada efeito permitido. Com o
 * mesmo CSS, HTML idêntico = pixels idênticos (mesmo raciocínio de
 * `envelopeArt.test.tsx`). Se uma mudança INTENCIONAL num estilo publicado for
 * aprovada, regenere a fixture no mesmo commit e explique no PR; se a mudança
 * for grande, o registro manda criar um id novo (cartas pagas guardam o id).
 *
 * Também trava os pontos de extensão novos: sem `dressing`, `shade` e
 * `labelInk`, nada aparece no HTML.
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import { getPreset, type PresentationId } from "@/content/presentation/presets";
import { Scene } from "./Scene";
import { Envelope } from "./Envelope";
import { EffectsLayer } from "./EffectsLayer";
import { envelopeFront } from "./seasonal/envelopeDressing";
import { PublicGiftView } from "@/components/share/PublicGiftView";

const PUBLISHED: PresentationId[] = ["papel-luz", "romantico", "noturno", "floral", "delicado"];

/** Uma tag por linha: o diff de uma falha aponta o elemento que mudou. */
const lines = (html: string) => html.replace(/></g, ">\n<") + "\n";

function render(id: PresentationId, front = false): string {
  const preset = getPreset(id);
  // `front`: o envelope como `/c/` o monta (o Natal leva o embrulho com a etiqueta).
  const envelope = front ? (
    <Envelope palette={preset.envelope} uid="c-env" {...envelopeFront(id, "c-env", "Para Ana")} />
  ) : (
    <Envelope palette={preset.envelope} uid="c-env" label="Para Ana" />
  );
  const parts = [
    "<!-- scene -->\n" + lines(renderToStaticMarkup(<Scene style={id} uid="c" fixed />)),
    "<!-- envelope -->\n" + lines(renderToStaticMarkup(envelope)),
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

/**
 * Natal liberado: o desenho aprovado fica travado como os dos cinco publicados
 * (cartas pagas passam a guardar `natal-laco`). Mudança intencional: regenere a
 * fixture no mesmo commit e explique no PR.
 */
describe("Natal liberado", () => {
  it("cena, envelope embrulhado e efeitos geram exatamente o HTML aprovado", () => {
    const approved = readFileSync("src/components/presentation/__fixtures__/style-natal-laco.html", "utf8");
    expect(render("natal-laco", true)).toBe(approved);
  });
});

describe("pontos de extensão do envelope", () => {
  const palette = getPreset("papel-luz").envelope;
  const html = (node: React.ReactElement) => renderToStaticMarkup(node);

  it("sem `dressing`, nenhum elemento de enfeite existe", () => {
    expect(html(<Envelope palette={palette} uid="e" label="Para Ana" />)).not.toContain("ps-dressing");
  });

  it("com `dressing`, o enfeite fica depois da aba externa e antes do lacre", () => {
    const out = html(
      <Envelope palette={palette} uid="e" label="Para Ana" dressing={<span data-testid="fita" />} />,
    );
    const flap = out.indexOf('class="ps-flap-out"');
    const dressing = out.indexOf('<div class="ps-dressing"><span data-testid="fita"></span></div>');
    const seal = out.indexOf('class="ps-seal"');
    expect(flap).toBeGreaterThan(-1);
    expect(dressing).toBeGreaterThan(flap);
    expect(seal).toBeGreaterThan(dressing);
  });

  it("`shade` e `labelInk` opcionais: ausentes, os valores de sempre; presentes, entram no desenho", () => {
    const plain = html(<Envelope palette={palette} uid="e" label="Para Ana" />);
    expect(plain).toContain('stop-color="#1c0710"');
    expect(plain).toContain('<p class="ps-env__label">Para Ana</p>');

    const themed = html(
      <Envelope palette={{ ...palette, shade: "#141833", labelInk: "#2a2433" }} uid="e" label="Para Ana" />,
    );
    expect(themed).toContain('stop-color="#141833"');
    expect(themed).not.toContain('stop-color="#1c0710"');
    expect(themed).toContain('<p class="ps-env__label" style="--ps-env-label:#2a2433">Para Ana</p>');
  });
});

describe("estilos ainda não desenhados", () => {
  // O Natal ganhou cena e efeitos próprios (natalTheme.test.tsx); o Ano-Novo segue na fundação.
  it("ano-novo-amanhecer: a cena cai na composição do Papel e Luz e o confete reservado não desenha nada", () => {
    const scene = renderToStaticMarkup(<Scene style="ano-novo-amanhecer" uid="c" fixed />);
    const papelLuz = renderToStaticMarkup(<Scene style="papel-luz" uid="c" fixed />);
    expect(scene).toBe(papelLuz.replace('data-style="papel-luz"', 'data-style="ano-novo-amanhecer"'));
    expect(renderToStaticMarkup(<EffectsLayer effect="confete" style="ano-novo-amanhecer" uid="fx" play />)).toBe("");
  });
});

describe("prévia pública /presente/", () => {
  it.each(PUBLISHED)("%s: a raiz diz o estilo e o estado aberto (envelope com a carta saindo)", (id) => {
    const preset = getPreset(id);
    const out = renderToStaticMarkup(
      <PublicGiftView
        preview={{
          style: id,
          effect: preset.effects.default,
          content: "generic",
          recipientFirstName: null,
          excerpt: null,
          photo: null,
          hasMusic: false,
        }}
      />,
    );
    expect(out).toMatch(new RegExp(`^<div class="ps ps-page"[^>]* data-style="${id}" data-stage="open">`));
    expect(out).toContain('class="ps-stage ps-stage--peek ps-gift__stage" data-state="open"');
  });
});
