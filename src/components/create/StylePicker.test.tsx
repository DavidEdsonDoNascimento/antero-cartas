/**
 * Seletor de estilos (D81): ordem de exibição separada dos ids gravados e selo
 * "Fim de ano". Hoje o Natal está liberado e o Ano-Novo em preparação (não
 * aparece); o segundo bloco simula o dia em que o Ano-Novo também ficar pronto.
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

describe("hoje (Natal liberado, Ano-Novo em preparação)", () => {
  it("os cinco publicados e o Natal logo depois do Papel e Luz, só ele com o selo", () => {
    const out = html();
    expect(labels(out).map((l) => l.split(":")[0])).toEqual([
      "Papel e Luz",
      "Natal",
      "Romântico",
      "Romântico Noturno",
      "Floral",
      "Delicado",
    ]);
    expect(labels(out)[1]).toBe("Natal: Um presente embrulhado com fita, para abrir com carinho (Fim de ano)");
    expect(out.match(/data-testid="style-group-badge"[^>]*>Fim de ano</g)).toHaveLength(1);
    expect(out).not.toMatch(/Ano-Novo|em breve/i);
  });
});

describe("quando o Ano-Novo também ficar pronto", () => {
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
