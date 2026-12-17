// @vitest-environment jsdom
/**
 * Miniatura do Natal no seletor de estilo (registro real: Natal liberado).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import { StylePicker } from "@/components/create/StylePicker";
import { getPreset } from "@/content/presentation/presets";

const css = readFileSync(path.resolve(__dirname, "../../../styles/presentation.css"), "utf8");

describe("Natal no seletor", () => {
  const html = renderToStaticMarkup(
    <StylePicker presentation="natal-laco" options={{ v: 1, effect: "estrelas" }} onSelect={() => {}} onEffect={() => {}} />,
  );

  it("aparece logo depois do Papel e Luz, como 'Natal', com o selo 'Fim de ano'", () => {
    const labels = [...html.matchAll(/<span class="mt-1\.5[^"]*">([^<]+)<\/span>/g)].map((m) => m[1]);
    expect(labels.slice(0, 2)).toEqual(["Papel e Luz", "Natal"]);
    expect(html).toContain(`aria-label="Natal: ${getPreset("natal-laco").description} (Fim de ano)"`);
    expect(html.match(/data-testid="style-group-badge"/g)).toHaveLength(1);
    expect(html).toContain(">Fim de ano</span>");
  });

  it("a miniatura usa a cena do Natal e vira um presente (fita e laço sobre o papel kraft)", () => {
    expect(html).toContain('class="ps ps-thumb"');
    expect(html).toMatch(/data-style="natal-laco" aria-hidden="true"><div class="ps-scene" data-style="natal-laco"/);
    expect(html).toContain('id="th-natal-laco-pn1-pine"');
    expect(css).toMatch(/\.ps-thumb\[data-style="natal-laco"\] \.ps-thumb__paper \{[^}]*#9e2b3a/);
    expect(css).toMatch(/\.ps-thumb\[data-style="natal-laco"\] \.ps-thumb__paper::after \{/);
  });

  it("efeitos do Natal, na ordem do tema, com 'Estrelas de papel' como padrão", () => {
    const chips = [...html.matchAll(/aria-pressed="(true|false)"[^>]*>([^<]+)</g)]
      .map((m) => [m[1], m[2]] as const)
      .filter(([, t]) => /efeito|Estrelas|Neve|Brilho/.test(t));
    expect(chips.map(([, t]) => t)).toEqual(["Sem efeito", "Estrelas de papel (padrão)", "Neve de papel", "Brilho"]);
    expect(chips.find(([p]) => p === "true")?.[1]).toBe("Estrelas de papel (padrão)");
  });
});
