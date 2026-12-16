// @vitest-environment jsdom
/** O criador mostra o preço vigente do servidor, nunca um valor do bundle (docs/0013). */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Cart } from "@/lib/types";

const fetchPlanPrices = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, fetchPlanPrices: (...args: unknown[]) => fetchPlanPrices(...args) };
});

const { StepPlan } = await import("./StepPlan");

let container: HTMLDivElement;
let root: Root;
const text = () => (container.textContent ?? "").replace(/ /g, " ");

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

async function render() {
  await act(async () => {
    root = createRoot(container);
    root.render(<StepPlan cart={{ planType: "LIMITED" } as Cart} update={vi.fn()} onContinue={vi.fn()} />);
  });
}

describe("StepPlan — preço do servidor", () => {
  it("mostra os preços recebidos do servidor para os dois planos", async () => {
    fetchPlanPrices.mockResolvedValue({
      plans: {
        LIMITED: { type: "LIMITED", amountCents: 2490, currency: "BRL" },
        PERMANENT: { type: "PERMANENT", amountCents: 5990, currency: "BRL" },
      },
    });
    await render();
    expect(text()).toContain("R$ 24,90");
    expect(text()).toContain("R$ 59,90");
    expect(text()).not.toContain("18,90");
    expect(text()).not.toContain("48,90");
  });

  it("sem resposta do servidor não mostra preço algum e oferece tentar de novo", async () => {
    fetchPlanPrices.mockRejectedValue(new Error("offline"));
    await render();
    expect(text()).not.toMatch(/R\$/);
    expect(text()).toContain("Não conseguimos carregar os preços agora");
    expect(container.querySelector('[aria-label="Preço indisponível"]')).not.toBeNull();
  });
});
