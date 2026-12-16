/**
 * Seletor de estilos (D81): ordem de exibição separada dos ids gravados e selo
 * "Fim de ano". Hoje os temas comemorativos estão em preparação e não aparecem;
 * o segundo bloco simula o dia em que ficarem prontos, para travar a ordem e o
 * selo antes do PR visual.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({ seasonalReady: false }));

vi.mock("@/content/presentation/presets", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/content/presentation/presets")>();
  return {
    ...mod,
    selectablePresets: () =>
      state.seasonalReady
        ? mod.PICKER_ORDER.map((id) => ({ ...mod.getPreset(id), ready: true }))
        : mod.selectablePresets(),
  };
});

const { StylePicker } = await import("./StylePicker");

function html() {
  return renderToStaticMarkup(
    <StylePicker presentation="papel-luz" options={null} onSelect={() => {}} onEffect={() => {}} />,
  );
}

const labels = (out: string) => [...out.matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);

beforeEach(() => {
  state.seasonalReady = false;
});

describe("hoje (temas em preparação)", () => {
  it("só os cinco publicados, na ordem de sempre, sem selo nem aviso de tema futuro", () => {
    const out = html();
    expect(labels(out).map((l) => l.split(":")[0])).toEqual([
      "Papel e Luz",
      "Romântico",
      "Romântico Noturno",
      "Floral",
      "Delicado",
    ]);
    expect(out).not.toMatch(/Natal|Ano-Novo|Fim de ano|em breve/i);
    expect(out).not.toContain("style-group-badge");
  });
});

describe("quando os temas comemorativos ficarem prontos", () => {
  it("entram depois do Papel e Luz, com o selo discreto e o nome acessível completo", () => {
    state.seasonalReady = true;
    const out = html();
    expect(labels(out).map((l) => l.split(":")[0])).toEqual([
      "Papel e Luz",
      "Natal",
      "Ano-Novo",
      "Romântico",
      "Romântico Noturno",
      "Floral",
      "Delicado",
    ]);
    expect(out.match(/data-testid="style-group-badge"[^>]*>Fim de ano</g)).toHaveLength(2);
    expect(labels(out)[1]).toBe("Natal: Um presente embrulhado com fita, para abrir com carinho (Fim de ano)");
    expect(labels(out)[0]).toBe("Papel e Luz: Papel claro, luz de janela e um ramo delicado");
  });
});
