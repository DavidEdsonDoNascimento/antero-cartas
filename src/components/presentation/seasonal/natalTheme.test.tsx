// @vitest-environment jsdom
/**
 * Natal "Laço de Presente" (D81): cena, embrulho do envelope, abertura própria
 * (2500 ms), "Estrelas de papel" e o que precisa continuar igual nos cinco
 * estilos publicados. A miniatura no seletor está em `natalPicker.test.tsx`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  DEFAULT_OPENING_MS,
  MAX_OPENING_MS,
  effectsDuringOpeningAt,
  getPreset,
  isSelectablePresentation,
  openingMs,
  resolveEffect,
  selectablePresets,
  type EffectId,
} from "@/content/presentation/presets";
import type { LetterContent } from "@/components/letter/LetterSheet";
import type { Cart } from "@/lib/types";
import { Scene } from "../Scene";
import { Envelope } from "../Envelope";
import { EffectsLayer } from "../EffectsLayer";
import { LetterPreview } from "@/components/create/LetterPreview";
import { PublicGiftView } from "@/components/share/PublicGiftView";
import { envelopeFront } from "./envelopeDressing";
import { GiftWrap, tagTextSize } from "./GiftWrap";

vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
const { RecipientExperience } = await import("../RecipientExperience");

const NATAL = getPreset("natal-laco");
const PUBLISHED = ["papel-luz", "romantico", "noturno", "floral", "delicado"] as const;

const css = readFileSync(path.resolve(__dirname, "../../../styles/presentation.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);
/** Só a seção do Natal do CSS (tudo o que vem depois do seu cabeçalho). */
const natalCss = readFileSync(
  path.resolve(__dirname, "../../../styles/presentation.css"),
  "utf8",
)
  .split('Natal — "Laço de Presente"')[1]
  .replace(/\/\*[\s\S]*?\*\//g, "");

const MUSIC: LetterContent["music"] = {
  videoId: "abc123XYZab",
  youtubeUrl: "https://www.youtube.com/watch?v=abc123XYZab",
  title: "Canção",
  source: "manual",
};

const LETTER: LetterContent = {
  title: "Feliz Natal",
  recipientName: "Ana",
  message: "Que esta noite seja cheia de abraços.",
  senderName: "Marina",
  signature: "Com carinho",
  media: [],
  music: null,
  relationshipStartDate: null,
  showRelationshipCounter: false,
};

const PHOTO = (id: string, position: number) => ({
  id,
  cartId: "c",
  type: "photo" as const,
  url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='3'/%3E",
  storageKey: null,
  position,
  framing: null,
  createdAt: "2026-12-01T00:00:00.000Z",
});

describe("registro do Natal", () => {
  it("liberado: selecionável e logo depois do Papel e Luz; o Ano-Novo segue em preparação", () => {
    expect(NATAL.ready).toBe(true);
    expect(isSelectablePresentation("natal-laco")).toBe(true);
    expect(getPreset("ano-novo-amanhecer").ready).toBe(false);
    expect(isSelectablePresentation("ano-novo-amanhecer")).toBe(false);
    expect(selectablePresets().map((p) => p.id)).toEqual(["papel-luz", "natal-laco", ...PUBLISHED.slice(1)]);
  });

  it("efeito padrão definitivo é 'Estrelas de papel'; 'Sem efeito', 'Neve de papel' e 'Brilho' continuam", () => {
    expect(NATAL.effects.default).toBe("estrelas");
    expect(NATAL.effects.allowed).toEqual(["none", "estrelas", "neve", "brilho"]);
    expect(resolveEffect(NATAL, null)).toBe("estrelas");
  });

  it("abertura própria de 2500 ms (dentro do teto) e estrelas começando no meio dela", () => {
    expect(openingMs(NATAL)).toBe(2500);
    expect(openingMs(NATAL)).toBeLessThanOrEqual(MAX_OPENING_MS);
    expect(effectsDuringOpeningAt(NATAL)).toBe(1500);
    for (const id of PUBLISHED) {
      expect(openingMs(getPreset(id))).toBe(DEFAULT_OPENING_MS);
      expect(effectsDuringOpeningAt(getPreset(id))).toBeNull();
    }
  });
});

describe("cena do Natal", () => {
  const scene = renderToStaticMarkup(<Scene style="natal-laco" uid="c" fixed />);

  it("tem composição própria (não cai mais no Papel e Luz)", () => {
    const papelLuz = renderToStaticMarkup(<Scene style="papel-luz" uid="c" fixed />);
    expect(scene).not.toBe(papelLuz.replace('data-style="papel-luz"', 'data-style="natal-laco"'));
    for (const piece of ["pine1", "pine2", "cinnamon", "orange1", "bauble1", "star1", "hang1", "ribbon"]) {
      expect(scene).toContain(`ps-d-${piece}`);
    }
    expect(scene).not.toContain("ps-d-cup"); // a xícara é do Papel e Luz
  });

  it("é decorativa e determinística (o HTML do servidor e o do navegador são iguais)", () => {
    expect(scene).toMatch(/^<div class="ps-scene ps-scene--fixed" data-style="natal-laco" aria-hidden="true">/);
    expect(renderToStaticMarkup(<Scene style="natal-laco" uid="c" fixed />)).toBe(scene);
  });

  it("a fita desfeita na mesa só aparece com a carta aberta", () => {
    expect(css).toMatch(/\.ps-scene\[data-style="natal-laco"\] \.ps-d-ribbon \{[^}]*opacity: 0;/);
    expect(css).toMatch(/\.ps\[data-stage="open"\] \.ps-scene\[data-style="natal-laco"\] \.ps-d-ribbon \{\s*opacity: 1;/);
  });
});

describe("envelope embrulhado", () => {
  it("o nome vai para a etiqueta: o Natal recebe o embrulho e não o 'Para Ana' escrito no envelope", () => {
    const front = envelopeFront("natal-laco", "c-env", "Para Ana");
    expect(front.label).toBeUndefined();
    const html = renderToStaticMarkup(<Envelope palette={NATAL.envelope} uid="c-env" {...front} />);
    expect(html).not.toContain("ps-env__label");
    expect(html).toContain('<div class="ps-dressing"><div class="ps-xm-wrap">');
    for (const part of ["band--t", "band--b", "band--l", "band--r", "loop--l", "loop--r", "tail--l", "tail--r", "twine"]) {
      expect(html).toContain(`ps-xm-${part}`);
    }
    expect(html).toContain('<span class="ps-xm-tag__text">Para Ana</span>');
    // O lacre "A" é o nó do laço: continua acima do embrulho.
    expect(html.indexOf("ps-dressing")).toBeLessThan(html.indexOf('class="ps-seal"'));
    // Ids de <defs> próprios da instância.
    expect(html).toContain('id="c-env-wrap-sat-l"');
  });

  it("todo o embrulho é decorativo: dentro do envelope aria-hidden, sem foco e sem toque", () => {
    const html = renderToStaticMarkup(
      <Envelope palette={NATAL.envelope} uid="e" {...envelopeFront("natal-laco", "e", "Para Ana")} />,
    );
    expect(html).toMatch(/^<div class="ps-env" aria-hidden="true">/);
    expect(html).not.toMatch(/tabindex|<button|<a /);
    expect(css).toMatch(/\.ps-dressing \{[^}]*pointer-events: none/);
  });

  it("etiqueta: o texto diminui com o nome e nunca é cortado (até 40 letras)", () => {
    expect(tagTextSize("Para Ana")).toBe("m");
    expect(tagTextSize("Para Maria Clara")).toBe("s");
    expect(tagTextSize("Para Maria Eduarda Albuquerque")).toBe("xs");
    expect(tagTextSize(`Para ${"A".repeat(40)}`)).toBe("xxs");
    expect(natalCss).not.toMatch(/\.ps-xm-tag__text \{[^}]*(text-overflow|overflow: hidden)/);
    const long = renderToStaticMarkup(<GiftWrap uid="g" label={`Para ${"Á".repeat(40)}`} />);
    expect(long).toContain(`Para ${"Á".repeat(40)}`);
    expect(long).toContain('data-size="xxs"');
  });

  it("os cinco estilos publicados montam exatamente o mesmo envelope de antes", () => {
    for (const id of PUBLISHED) {
      const p = getPreset(id);
      expect(envelopeFront(id, "c-env", "Para Ana")).toEqual({ label: "Para Ana" });
      expect(renderToStaticMarkup(<Envelope palette={p.envelope} uid="c-env" {...envelopeFront(id, "c-env", "Para Ana")} />)).toBe(
        renderToStaticMarkup(<Envelope palette={p.envelope} uid="c-env" label="Para Ana" />),
      );
    }
  });

  it("/c/ e a prévia 'Ver como vai abrir' montam o envelope pelo mesmo ponto (envelopeFront)", () => {
    const src = (rel: string) => readFileSync(path.resolve(__dirname, rel), "utf8");
    expect(src("../../../app/c/[slug]/page.tsx")).toContain('{...envelopeFront(preset.id, "c-env",');
    expect(src("../../create/CreateFlow.tsx")).toContain('{...envelopeFront(preset.id, "op-env",');
  });
});

/** Segundos de `animation: nome dur easing delay ...` → fim (dur + delay) em ms. */
function animationEnds(block: string): { name: string; end: number }[] {
  return [...block.matchAll(/animation:\s*(ps-[a-z-]+)\s+([\d.]+)s\s+(?:cubic-bezier\([^)]*\)|[a-z-]+)\s+([\d.]+)s/g)].map(
    (m) => ({ name: m[1], end: Math.round((Number(m[2]) + Number(m[3])) * 1000) }),
  );
}

describe("coreografia da abertura (CSS)", () => {
  const opening = natalCss.slice(natalCss.indexOf('.ps-stage[data-state="opening"] .ps-xm-wrap'));

  it("antes do toque: um brilho na fita e um balanço da etiqueta, uma vez só, e só com movimento", () => {
    const closed = [...natalCss.matchAll(/@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}/g)]
      .map((m) => m[1])
      .join("\n");
    expect(closed).toMatch(/\.ps-stage\[data-state="closed"\] \.ps-xm-sheen::after \{\s*animation: ps-xm-sheen [\d.]+s [a-z-]+ [\d.]+s 1 both/);
    expect(closed).toMatch(/\.ps-stage\[data-state="closed"\] \.ps-xm-tag \{\s*animation: ps-xm-tag-sway [\d.]+s [a-z-]+ [\d.]+s 1 both/);
    expect(natalCss).not.toMatch(/\binfinite\b/);
  });

  it("ordem: laço reage → alças recolhem → pontas soltam → fita sai → envelope abre → carta sobe", () => {
    const start = (sel: string) => {
      const m = opening.match(new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{[^}]*?(?:animation: ps-[a-z-]+ [\\d.]+s [^;]*?([\\d.]+)s both|animation-delay: ([\\d.]+)s)`));
      expect(m, sel).not.toBeNull();
      return Number(m![1] ?? m![2]);
    };
    const knot = 0; // o nó (lacre) reage no instante do toque
    const loops = start('.ps-stage[data-state="opening"] .ps-xm-loop--l');
    const tails = start('.ps-stage[data-state="opening"] .ps-xm-tail--l');
    const bands = start('.ps-stage[data-state="opening"] .ps-xm-band--l');
    const flap = start('.ps[data-style="natal-laco"] .ps-stage[data-state="opening"] .ps-flap-out');
    const letter = start('.ps[data-style="natal-laco"] .ps-stage[data-state="opening"] .ps-letter');
    expect(knot).toBeLessThan(loops);
    expect(loops).toBeLessThan(tails);
    expect(tails).toBeLessThan(bands);
    expect(bands).toBeLessThan(flap);
    expect(flap).toBeLessThan(letter);
    expect(opening).toMatch(/\.ps\[data-style="natal-laco"\] \.ps-stage\[data-state="opening"\] \.ps-seal \{\s*animation: ps-xm-knot/);
  });

  it("tudo termina dentro dos 2500 ms do estilo (a carta acaba de subir no fim)", () => {
    const ends = animationEnds(opening);
    expect(ends.length).toBeGreaterThanOrEqual(9);
    for (const { name, end } of ends) expect(end, name).toBeLessThanOrEqual(openingMs(NATAL));
    const letter = opening.match(
      /\.ps\[data-style="natal-laco"\] \.ps-stage\[data-state="opening"\] \.ps-letter \{\s*animation-duration: ([\d.]+)s;\s*animation-delay: ([\d.]+)s;/,
    )!;
    expect(Math.round((Number(letter[1]) + Number(letter[2])) * 1000)).toBe(openingMs(NATAL));
  });

  it("as peças do embrulho só animam transform e opacity (compositor)", () => {
    const frames = [...natalCss.matchAll(/@keyframes (ps-xm-[a-z-]+) \{([\s\S]*?)\n\}/g)];
    expect(frames.length).toBeGreaterThanOrEqual(10);
    for (const [, name, body] of frames) {
      const props = [...body.matchAll(/([a-z-]+):/g)].map((m) => m[1]);
      expect(props.filter((p) => p !== "transform" && p !== "opacity"), name).toEqual([]);
    }
  });

  it("movimento reduzido: o embrulho fica parado e nunca aparece no meio de uma abertura", () => {
    expect(natalCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.ps-stage\[data-state="opening"\] \.ps-xm-wrap \{\s*visibility: hidden;/,
    );
    // Fora de `no-preference` nenhuma regra do embrulho anima.
    const outside = natalCss.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}/g, "");
    expect(outside.replace(/@keyframes[\s\S]*?\n\}/g, "")).not.toMatch(/\banimation(-name)?:\s*ps-xm/);
  });
});

describe("efeitos de papel", () => {
  const fx = (effect: EffectId, delayMs?: number) =>
    renderToStaticMarkup(<EffectsLayer effect={effect} style="natal-laco" uid="fx" play delayMs={delayMs} />);

  it("Estrelas de papel: 9 estrelas, decorativas, com as cores do Natal", () => {
    const html = fx("estrelas");
    expect(html).toMatch(/^<div class="ps-fx" data-effect="estrelas" data-play="true" aria-hidden="true">/);
    expect(html.match(/ps-fx__star/g)).toHaveLength(9);
    for (const c of ["#c4485a", "#ecd08e", "#5a9470"]) expect(html).toContain(c);
  });

  it("Neve de papel: 10 flocos recortados", () => {
    expect(fx("neve").match(/ps-fx__flake/g)).toHaveLength(10);
  });

  it("Sem efeito: nada no HTML", () => {
    expect(fx("none")).toBe("");
  });

  it("o atraso opcional só aparece quando pedido (os estilos publicados não mudam)", () => {
    expect(fx("estrelas", 1500)).toContain('style="--fx-delay:1500ms"');
    expect(fx("estrelas")).not.toContain("--fx-delay");
  });

  it("tocam uma vez, atrás do conteúdo, sem toque, e somem com movimento reduzido ou aparelho modesto", () => {
    expect(css).toMatch(/\.ps-fx \{[^}]*z-index: 1;[^}]*pointer-events: none/);
    expect(css).toMatch(/\.ps-fx\[data-play\] \.ps-fx__star \{\s*animation: ps-star-drift var\(--t\) [^;]*calc\(var\(--d\) \+ var\(--fx-delay, 0s\)\) 1 both/);
    expect(css).toMatch(/\.ps-fx\[data-play\] \.ps-fx__flake \{\s*animation: ps-flake-fall var\(--t\) [^;]* 1 both/);
    expect(css).toMatch(/\.ps\[data-lowfx\] \.ps-fx \{\s*display: none/);
  });
});

describe("folha aberta, prévia do editor e prévia pública", () => {
  it("prévia do editor: moldura e cena do Natal com a mesma folha", () => {
    const cart = {
      ...LETTER,
      theme: "celebracao",
      presentation: "natal-laco",
      presentationOptions: { v: 1, effect: "estrelas" },
    } as unknown as Cart;
    const html = renderToStaticMarkup(<LetterPreview cart={cart} />);
    expect(html).toMatch(/^<div class="ps ps-frame"[^>]* data-style="natal-laco"/);
    expect(html).toContain('class="ps-scene" data-style="natal-laco"');
    expect(html).toContain("ps-d-pine1");
    expect(html).toContain("Que esta noite seja cheia de abraços.");
  });

  it("folha: detalhes romã e dourado só no Natal, sem tocar no texto do cliente", () => {
    expect(natalCss).toMatch(/\.ps\[data-style="natal-laco"\] \.ps-sheet::before \{/);
    expect(natalCss).toMatch(/\.ps\[data-style="natal-laco"\] \.ps-sheet__ornament::before,/);
    expect(natalCss).not.toMatch(/\.ps-sheet__(message|title|signature)[^{]*\{[^}]*content:/);
  });

  it("/presente/: envelope aberto, sem embrulho e sem animação de fita; a fita fica desfeita na mesa", () => {
    const html = renderToStaticMarkup(
      <PublicGiftView
        preview={{
          style: "natal-laco",
          effect: "estrelas",
          content: "full",
          recipientFirstName: "Ana",
          excerpt: { text: "Que esta noite", truncated: true },
          photo: null,
          hasMusic: true,
        }}
      />,
    );
    expect(html).toMatch(/^<div class="ps ps-page"[^>]* data-style="natal-laco" data-stage="open">/);
    expect(html).not.toContain("ps-xm-");
    expect(html).toContain("ps-d-ribbon");
    expect(html).toContain('data-effect="estrelas"');
  });
});

let container: HTMLDivElement;
let root: Root;
let reduced = false;

beforeEach(() => {
  vi.useFakeTimers();
  reduced = false;
  window.matchMedia = ((q: string) => ({
    matches: q.includes("reduce") && reduced,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  globalThis.IntersectionObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  } as unknown as typeof IntersectionObserver;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

function renderNatal({
  letter = LETTER,
  effect = "estrelas",
  preview = false,
  style = "natal-laco",
}: { letter?: LetterContent; effect?: EffectId; preview?: boolean; style?: "natal-laco" | "papel-luz" } = {}) {
  const preset = getPreset(style);
  act(() =>
    root.render(
      <RecipientExperience
        letter={letter}
        preset={preset}
        effect={effect}
        scene={<Scene style={preset.id} uid="c" fixed />}
        envelope={<Envelope palette={preset.envelope} uid="c-env" {...envelopeFront(preset.id, "c-env", "Para Ana")} />}
        preview={preview}
        onClose={preview ? () => {} : undefined}
      />,
    ),
  );
}

const hit = () => container.querySelector<HTMLButtonElement>("button.ps-stage__hit")!;
const root$ = () => container.querySelector<HTMLElement>(".ps")!;
const fxLayer = () => container.querySelector<HTMLElement>(".ps-fx");

describe("abertura do Natal no navegador", () => {
  it("o envelope embrulhado é o botão (nativo, com o nome); abre em 2500 ms, não em 1900", () => {
    renderNatal();
    expect(hit().getAttribute("aria-label")).toBe("Abrir a cartinha para Ana");
    expect(container.querySelector(".ps-stage .ps-xm-wrap")).not.toBeNull();
    act(() => hit().click());
    expect(root$().dataset.stage).toBe("opening");
    act(() => vi.advanceTimersByTime(DEFAULT_OPENING_MS));
    expect(root$().dataset.stage).toBe("opening");
    act(() => vi.advanceTimersByTime(openingMs(NATAL) - DEFAULT_OPENING_MS - 1));
    expect(root$().dataset.stage).toBe("opening");
    act(() => vi.advanceTimersByTime(1));
    expect(root$().dataset.stage).toBe("open");
    // Aberta: a cena fica parada (o embrulho saiu com o envelope) e a folha recebe o foco.
    expect(container.querySelector(".ps-xm-wrap")).toBeNull();
  });

  it("dois toques no mesmo instante abrem uma vez só", () => {
    renderNatal();
    act(() => {
      hit().click();
      hit().click();
    });
    act(() => vi.advanceTimersByTime(openingMs(NATAL)));
    expect(root$().dataset.stage).toBe("open");
  });

  it("as estrelas começam durante a abertura, com o mesmo atraso antes e depois de abrir", () => {
    renderNatal();
    expect(fxLayer()!.hasAttribute("data-play")).toBe(false);
    act(() => hit().click());
    expect(fxLayer()!.dataset.play).toBe("true");
    expect(fxLayer()!.style.getPropertyValue("--fx-delay")).toBe("1500ms");
    act(() => vi.advanceTimersByTime(openingMs(NATAL)));
    expect(fxLayer()!.dataset.play).toBe("true");
    expect(fxLayer()!.style.getPropertyValue("--fx-delay")).toBe("1500ms");
  });

  it("estilo publicado: o efeito continua só com a carta aberta e sem atraso extra", () => {
    renderNatal({ style: "papel-luz", effect: "brilho" });
    act(() => hit().click());
    expect(fxLayer()!.hasAttribute("data-play")).toBe(false);
    act(() => vi.advanceTimersByTime(DEFAULT_OPENING_MS));
    expect(fxLayer()!.dataset.play).toBe("true");
    expect(fxLayer()!.getAttribute("style")).toBeNull();
  });

  it("Sem efeito: nenhuma partícula, mas o laço se desfaz do mesmo jeito", () => {
    renderNatal({ effect: "none" });
    expect(fxLayer()).toBeNull();
    act(() => hit().click());
    expect(container.querySelector('.ps-stage[data-state="opening"] .ps-xm-wrap')).not.toBeNull();
    act(() => vi.advanceTimersByTime(openingMs(NATAL)));
    expect(root$().dataset.stage).toBe("open");
  });

  it("movimento reduzido: abre direto, sem a sequência do laço", () => {
    reduced = true;
    renderNatal();
    act(() => hit().click());
    expect(root$().dataset.stage).toBe("open");
  });

  it("música: nada toca com o envelope fechado; o player monta no próprio toque", () => {
    renderNatal({ letter: { ...LETTER, music: MUSIC } });
    expect(container.querySelector('[data-testid="music-tag"]')).not.toBeNull();
    expect(container.querySelector("iframe")).toBeNull();
    act(() => hit().click());
    act(() => vi.advanceTimersByTime(openingMs(NATAL)));
    expect(container.querySelectorAll("iframe")).toHaveLength(1);
  });

  it("fotos: o mesmo carrossel (fita adesiva do Natal) na folha aberta", () => {
    renderNatal({ letter: { ...LETTER, media: [PHOTO("a", 0), PHOTO("b", 1)] } });
    act(() => hit().click());
    act(() => vi.advanceTimersByTime(openingMs(NATAL)));
    expect(container.querySelectorAll(".ps-open img").length).toBeGreaterThan(0);
    expect(container.querySelector(".ps-open .tape")).not.toBeNull();
  });

  it("prévia 'Ver como vai abrir': mesma abertura, com 'Voltar para a edição'", () => {
    renderNatal({ preview: true });
    expect(container.querySelector(".ps-xm-tag__text")?.textContent).toBe("Para Ana");
    act(() => hit().click());
    act(() => vi.advanceTimersByTime(openingMs(NATAL)));
    expect(root$().dataset.stage).toBe("open");
    expect([...container.querySelectorAll("button")].some((b) => b.textContent === "Voltar para a edição")).toBe(true);
  });
});
