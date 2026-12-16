// @vitest-environment jsdom
/**
 * Preço no checkout (docs/0013): o formulário mostra o preço vigente do
 * SERVIDOR, envia o valor exibido só para detectar tela desatualizada, trata
 * o 409 `price_changed` sem criar pedido e, depois que o pedido existe,
 * mostra o valor do PEDIDO — inclusive quando ele manteve um valor antigo.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Cart } from "@/lib/types";

const fetchCart = vi.fn();
const fetchPlanPrices = vi.fn();
const createOrder = vi.fn();
const loadSession = vi.fn();

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    fetchCart: (...args: unknown[]) => fetchCart(...args),
    fetchPlanPrices: (...args: unknown[]) => fetchPlanPrices(...args),
    createOrder: (...args: unknown[]) => createOrder(...args),
  };
});
vi.mock("@/lib/cartSession", () => ({ loadSession: () => loadSession(), clearSession: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const CART = { id: "cart_test", title: "Para você", planType: "LIMITED" } as Cart;
const prices = (limited: number, permanent = 5990) => ({
  plans: {
    LIMITED: { type: "LIMITED", amountCents: limited, currency: "BRL" },
    PERMANENT: { type: "PERMANENT", amountCents: permanent, currency: "BRL" },
  },
});
const ORDER = {
  id: "order_1",
  cartId: "cart_test",
  status: "PENDING",
  planType: "LIMITED",
  amount: 2490,
  currency: "BRL",
  paidAt: null,
  createdAt: new Date().toISOString(),
};

let container: HTMLDivElement;
let root: Root;
const text = () => (container.textContent ?? "").replace(/ /g, " ");

beforeEach(() => {
  vi.clearAllMocks();
  loadSession.mockReturnValue({ cartId: "cart_test", editToken: "tok_test" });
  fetchCart.mockResolvedValue({ cart: CART });
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function render(mode: "mock" | "real" = "mock") {
  vi.stubEnv("NEXT_PUBLIC_PAYMENT_MODE", mode);
  vi.resetModules();
  const { CheckoutClient } = await import("./CheckoutClient");
  const api = await import("@/lib/api");
  await act(async () => {
    root = createRoot(container);
    root.render(<CheckoutClient cartId="cart_test" />);
  });
  return api;
}

function setInput(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

async function fillAndSubmit() {
  const inputs = container.querySelectorAll<HTMLInputElement>("input:not([type=checkbox])");
  await act(async () => {
    setInput(inputs[0], "Ana Teste");
    setInput(inputs[1], "ana@example.com");
    container.querySelector<HTMLInputElement>("input[type=checkbox]")!.click();
  });
  await act(async () => {
    container.querySelector<HTMLButtonElement>("button[type=submit]")!.click();
  });
}

describe("CheckoutClient — preço do servidor", () => {
  it("mostra o preço vigente do servidor (não um valor do bundle) no resumo e no botão", async () => {
    fetchPlanPrices.mockResolvedValue(prices(2490));
    await render();
    expect(fetchPlanPrices).toHaveBeenCalledTimes(1);
    expect(text()).toContain("R$ 24,90");
    expect(text()).toContain("Continuar — R$ 24,90");
    expect(text()).not.toContain("18,90");
  });

  it("envia o valor exibido só como conferência; o plano continua sendo o da carta", async () => {
    fetchPlanPrices.mockResolvedValue(prices(2490));
    createOrder.mockResolvedValue({ order: ORDER });
    await render();
    await fillAndSubmit();
    expect(createOrder).toHaveBeenCalledTimes(1);
    expect(createOrder.mock.calls[0][1]).toMatchObject({
      cartId: "cart_test",
      planType: "LIMITED",
      expectedAmountCents: 2490,
    });
    expect(createOrder.mock.calls[0][1]).not.toHaveProperty("amount");
  });

  it("preço mudou entre a exibição e a confirmação: avisa, mostra o novo valor e não segue", async () => {
    fetchPlanPrices.mockResolvedValueOnce(prices(2490)).mockResolvedValueOnce(prices(2990));
    const api = await render();
    createOrder.mockRejectedValueOnce(
      new api.ApiClientError("price_changed", "O preço do plano Essencial mudou para R$ 29,90.", 409),
    );
    await fillAndSubmit();

    expect(text()).toContain("O preço do plano Essencial mudou de R$ 24,90 para R$ 29,90");
    expect(text()).toContain("Continuar — R$ 29,90");
    expect(text()).toContain("Seu pedido"); // continua no formulário

    // A pessoa confirma de novo: agora o valor conferido é o novo.
    createOrder.mockResolvedValueOnce({ order: { ...ORDER, amount: 2990 } });
    await act(async () => {
      container.querySelector<HTMLButtonElement>("button[type=submit]")!.click();
    });
    expect(createOrder).toHaveBeenCalledTimes(2);
    expect(createOrder.mock.calls[1][1].expectedAmountCents).toBe(2990);
  });

  it("sem preço (falha ao carregar) não mostra valor nem deixa enviar, e permite tentar de novo", async () => {
    fetchPlanPrices.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(prices(2490));
    await render();
    expect(text()).toContain("Não foi possível carregar o preço agora.");
    expect(text()).not.toMatch(/R\$ \d/);
    expect(container.querySelector<HTMLButtonElement>("button[type=submit]")!.disabled).toBe(true);

    const retry = [...container.querySelectorAll("button")].find((b) => b.textContent === "Tentar de novo")!;
    await act(async () => retry.click());
    expect(text()).toContain("R$ 24,90");
  });

  it("modo real: a escolha do pagamento mostra o valor do PEDIDO", async () => {
    fetchPlanPrices.mockResolvedValue(prices(2490));
    createOrder.mockResolvedValue({ order: ORDER });
    await render("real");
    await fillAndSubmit();
    expect(text()).toContain("Como você quer pagar?");
    expect(text()).toContain("Plano Essencial · R$ 24,90");
    expect(text()).not.toContain("esse valor foi mantido");
  });

  it("modo real: pedido que já tinha cobrança com valor antigo avisa que o valor foi mantido", async () => {
    fetchPlanPrices.mockResolvedValue(prices(2490));
    createOrder.mockResolvedValue({ order: { ...ORDER, amount: 1890 } });
    await render("real");
    await fillAndSubmit();
    expect(text()).toContain("Plano Essencial · R$ 18,90");
    expect(text()).toContain("Este pedido já tinha um pagamento gerado por R$ 18,90, e esse valor foi mantido.");
  });
});
