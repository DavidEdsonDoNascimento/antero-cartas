import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  DEFAULT_OPENING_MS,
  DEFAULT_PRESENTATION,
  EFFECT_IDS,
  EFFECT_LABELS,
  MAX_OPENING_MS,
  PICKER_ORDER,
  PRESENTATION_IDS,
  PRESET_GROUP_LABELS,
  getPreset,
  isSelectablePresentation,
  openingMs,
  parsePresentationOptions,
  presetForLegacyTheme,
  presets,
  resolveEffect,
  resolveExperience,
  selectablePresets,
} from "./presets";
import { themes } from "@/content/themes";
import { contrastHex, WCAG_AA } from "@/lib/contrast";
import { SCENE_STYLES } from "@/components/presentation/Scene";
import { EFFECT_COLOR_STYLES, RENDERED_EFFECTS } from "@/components/presentation/EffectsLayer";

/** Os cinco estilos publicados até a 2.0: cartas pagas guardam estes ids. */
const PUBLISHED = ["papel-luz", "romantico", "noturno", "floral", "delicado"] as const;
/** Temas comemorativos (D81): Natal liberado, Ano-Novo em preparação. */
const SEASONAL = ["natal-laco", "ano-novo-amanhecer"] as const;

describe("registro de estilos", () => {
  it("ids: os publicados nunca mudam de nome nem de posição; novos só entram no fim", () => {
    expect(presets.map((p) => p.id)).toEqual([...PRESENTATION_IDS]);
    expect(PRESENTATION_IDS.slice(0, PUBLISHED.length)).toEqual([...PUBLISHED]);
    expect(PRESENTATION_IDS).toEqual([...PUBLISHED, ...SEASONAL]);
    expect(EFFECT_IDS.slice(0, 4)).toEqual(["none", "petalas", "borboletas", "brilho"]);
    expect(EFFECT_IDS).toEqual(["none", "petalas", "borboletas", "brilho", "estrelas", "neve", "confete"]);
  });

  it("Papel e Luz é o padrão; selecionáveis: Papel e Luz, Natal e os outros quatro publicados", () => {
    expect(DEFAULT_PRESENTATION).toBe("papel-luz");
    expect(selectablePresets().map((p) => p.id)).toEqual(["papel-luz", "natal-laco", "romantico", "noturno", "floral", "delicado"]);
    for (const id of PUBLISHED) expect(isSelectablePresentation(id)).toBe(true);
  });

  it("Natal liberado; Ano-Novo registrado, mas em preparação (ready: false)", () => {
    expect(getPreset("natal-laco").ready).toBe(true);
    expect(isSelectablePresentation("natal-laco")).toBe(true);
    expect(getPreset("ano-novo-amanhecer").ready).toBe(false);
    expect(isSelectablePresentation("ano-novo-amanhecer")).toBe(false);
    for (const id of SEASONAL) expect(getPreset(id).id).toBe(id);
    expect(isSelectablePresentation("nao-existe")).toBe(false);
    expect(isSelectablePresentation(null)).toBe(false);
  });

  it("nomes públicos, agrupamento e efeitos planejados dos temas comemorativos", () => {
    const natal = getPreset("natal-laco");
    const anoNovo = getPreset("ano-novo-amanhecer");
    expect([natal.label, anoNovo.label]).toEqual(["Natal", "Ano-Novo"]);
    expect([natal.group, anoNovo.group]).toEqual(["fim-de-ano", "fim-de-ano"]);
    expect(PRESET_GROUP_LABELS["fim-de-ano"]).toBe("Fim de ano");
    expect([...natal.effects.allowed].sort()).toEqual(["brilho", "estrelas", "neve", "none"]);
    expect([...anoNovo.effects.allowed].sort()).toEqual(["brilho", "confete", "none"]);
    expect(EFFECT_LABELS.estrelas).toBe("Estrelas de papel");
    expect(EFFECT_LABELS.neve).toBe("Neve de papel");
    expect(EFFECT_LABELS.confete).toBe("Confete de papel");
  });

  it("ordem do seletor: todos os ids uma vez só; Papel e Luz, Natal, Ano-Novo e depois os demais", () => {
    expect([...PICKER_ORDER].sort()).toEqual([...PRESENTATION_IDS].sort());
    expect(new Set(PICKER_ORDER).size).toBe(PICKER_ORDER.length);
    expect(PICKER_ORDER).toEqual(["papel-luz", "natal-laco", "ano-novo-amanhecer", "romantico", "noturno", "floral", "delicado"]);
    // O seletor segue a ordem de exibição, filtrando quem não está pronto.
    expect(selectablePresets().map((p) => p.id)).toEqual(PICKER_ORDER.filter((id) => getPreset(id).ready));
  });

  it("campos opcionais novos: os cinco publicados continuam sem eles (valores padrão de sempre)", () => {
    expect(DEFAULT_OPENING_MS).toBe(1900);
    for (const id of PUBLISHED) {
      const p = getPreset(id);
      expect(p.opening).toBeUndefined();
      expect(openingMs(p)).toBe(1900);
      expect(p.group).toBeUndefined();
      expect(p.envelope.shade).toBeUndefined();
      expect(p.envelope.labelInk).toBeUndefined();
    }
  });

  it("abertura própria, quando declarada, fica entre o padrão e o teto", () => {
    for (const p of presets) {
      expect(openingMs(p)).toBeGreaterThanOrEqual(DEFAULT_OPENING_MS);
      expect(openingMs(p)).toBeLessThanOrEqual(MAX_OPENING_MS);
    }
    expect(openingMs({ ...getPreset("natal-laco"), opening: { ms: 2500 } })).toBe(2500);
  });

  it("um estilo só fica pronto desenhado por inteiro: cena, cores de efeito e só efeitos que já existem", () => {
    for (const p of presets.filter((x) => x.ready)) {
      expect(SCENE_STYLES, `${p.id} sem cena`).toContain(p.id);
      expect(EFFECT_COLOR_STYLES, `${p.id} sem cores de efeito`).toContain(p.id);
      for (const e of p.effects.allowed) expect(RENDERED_EFFECTS, `${p.id} oferece ${e}`).toContain(e);
    }
  });

  it("efeitos reservados (estrelas, neve, confete) não aparecem em nenhum estilo publicado", () => {
    for (const id of PUBLISHED) {
      for (const e of ["estrelas", "neve", "confete"] as const) {
        expect(getPreset(id).effects.allowed).not.toContain(e);
      }
    }
  });

  it("os cinco estilos publicados têm exatamente os tokens de antes (fixture gravada na master)", () => {
    const before = JSON.parse(
      readFileSync("src/content/presentation/__fixtures__/published-presets.json", "utf8"),
    ) as unknown[];
    expect(JSON.parse(JSON.stringify(presets.filter((p) => (PUBLISHED as readonly string[]).includes(p.id))))).toEqual(
      before,
    );
  });

  it("Natal liberado: tokens travados como os aprovados (cartas pagas passam a guardar o id)", () => {
    const approved = JSON.parse(readFileSync("src/content/presentation/__fixtures__/natal-laco-preset.json", "utf8"));
    expect(JSON.parse(JSON.stringify(getPreset("natal-laco")))).toEqual(approved);
  });

  it("cada estilo tem efeito padrão permitido e sempre deixa desligar", () => {
    for (const p of presets) {
      expect(p.effects.allowed).toContain(p.effects.default);
      expect(p.effects.allowed).toContain("none");
      expect(p.effects.allowed.length).toBeLessThanOrEqual(4);
    }
  });

  it("cada estilo aponta para um tema legado que existe (fallback de rollback)", () => {
    const legacy = new Set(themes.map((t) => t.id));
    for (const p of presets) expect(legacy.has(p.legacyTheme)).toBe(true);
  });

  it("estilos são visualmente distintos: nenhuma cena, papel ou envelope repetido", () => {
    const sig = (p: (typeof presets)[number]) => [p.scene.base, p.letter.cardBg, p.envelope.paper[0]].join();
    expect(new Set(presets.map(sig)).size).toBe(presets.length);
  });
});

describe("resolução", () => {
  it("id desconhecido cai no padrão", () => {
    expect(getPreset("nao-existe").id).toBe("papel-luz");
    expect(getPreset(null).id).toBe("papel-luz");
  });

  it("efeito inválido, de outro estilo ou opções malformadas caem no padrão do estilo", () => {
    const noturno = getPreset("noturno");
    expect(resolveEffect(noturno, { v: 1, effect: "brilho" })).toBe("brilho");
    expect(resolveEffect(noturno, { v: 1, effect: "borboletas" })).toBe("brilho");
    expect(resolveEffect(noturno, { v: 1, effect: "fogos" })).toBe("brilho");
    expect(resolveEffect(noturno, { v: 2, effect: "petalas" })).toBe("brilho");
    expect(resolveEffect(noturno, "lixo")).toBe("brilho");
    expect(resolveEffect(noturno, { v: 1, effect: "none" })).toBe("none");
  });

  it("parsePresentationOptions não aceita nada fora do contrato", () => {
    expect(parsePresentationOptions({ v: 1, effect: "petalas", extra: 1 })).toEqual({ v: 1, effect: "petalas" });
    expect(parsePresentationOptions([1])).toBeNull();
    expect(parsePresentationOptions(null)).toBeNull();
  });

  it("carta sem estilo é legada; com estilo (mesmo desconhecido) é nova", () => {
    expect(resolveExperience({ presentation: null }).kind).toBe("legacy");
    expect(resolveExperience({}).kind).toBe("legacy");
    expect(resolveExperience({ presentation: "floral" })).toMatchObject({
      kind: "presentation",
      preset: { id: "floral" },
      effect: "borboletas",
    });
    expect(resolveExperience({ presentation: "futuro" })).toMatchObject({
      kind: "presentation",
      preset: { id: "papel-luz" },
    });
  });

  it("Natal abre com o próprio preset e o efeito padrão 'Estrelas de papel'", () => {
    expect(resolveExperience({ presentation: "natal-laco" })).toMatchObject({
      kind: "presentation",
      preset: { id: "natal-laco" },
      effect: "estrelas",
    });
    // Efeito permitido pelo tema: a resolução aceita.
    expect(resolveEffect(getPreset("natal-laco"), { v: 1, effect: "neve" })).toBe("neve");
    // Efeito de outro tema: cai no padrão do Natal ("Estrelas de papel").
    expect(resolveEffect(getPreset("natal-laco"), { v: 1, effect: "confete" })).toBe("estrelas");
  });

  it("tema legado → estilo mais próximo", () => {
    expect(presetForLegacyTheme("romantico")).toBe("romantico");
    expect(presetForLegacyTheme("elegante")).toBe("noturno");
    expect(presetForLegacyTheme("celebracao")).toBe("floral");
    expect(presetForLegacyTheme("delicado")).toBe("delicado");
    expect(presetForLegacyTheme("xyz")).toBe("papel-luz");
  });
});

/**
 * Pares de cor REALMENTE desenhados pela folha v2 (`LetterSheet`), pela cena
 * (`RecipientExperience`, `PublicGiftView`) e pelas peças reaproveitadas
 * (`CardCreateInvite`, `CardMusicBadge`).
 */
describe.each(presets)("contraste do estilo $id", (p) => {
  const L = p.letter;
  it("texto da carta e texto secundário sobre o papel (4,5:1)", () => {
    expect(contrastHex(L.ink, L.cardBg)).toBeGreaterThanOrEqual(WCAG_AA.text);
    expect(contrastHex(L.inkMuted, L.cardBg)).toBeGreaterThanOrEqual(WCAG_AA.text);
  });
  it("ornamento e indicador do carrossel sobre o papel (3:1)", () => {
    expect(contrastHex(L.accentOnCard, L.cardBg)).toBeGreaterThanOrEqual(WCAG_AA.largeTextOrNonText);
  });
  it("botões sobre accent (4,5:1)", () => {
    expect(contrastHex(L.onAccent, L.accent)).toBeGreaterThanOrEqual(WCAG_AA.text);
  });
  it("selo de criação e convite final sobre o fundo (envelopeBg)", () => {
    expect(contrastHex(L.onEnvelope, L.envelopeBg)).toBeGreaterThanOrEqual(WCAG_AA.largeTextOrNonText);
    expect(contrastHex(L.onEnvelopeMuted, L.envelopeBg)).toBeGreaterThanOrEqual(WCAG_AA.text);
  });
  it("texto da cena sobre o véu e botão principal (4,5:1)", () => {
    expect(contrastHex(p.scene.text, p.scene.textBackdrop)).toBeGreaterThanOrEqual(WCAG_AA.text);
    expect(contrastHex(p.scene.textMuted, p.scene.textBackdrop)).toBeGreaterThanOrEqual(WCAG_AA.text);
    expect(contrastHex(p.scene.onButton, p.scene.button)).toBeGreaterThanOrEqual(WCAG_AA.text);
  });
});
