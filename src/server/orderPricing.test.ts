/**
 * Regra pura que decide se um pedido PENDING pode receber o preço vigente
 * (docs/0013 §5). A equivalência com o fragmento Prisma usado no
 * `updateMany` está em `planPricing.isolated.integration.test.ts`.
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: {} }));
const { pendingChargeState } = await import("@/server/orderService");

const NOW = new Date("2026-12-16T15:00:00Z");
const MIN = 60_000;

function order(overrides: Partial<Parameters<typeof pendingChargeState>[0]> = {}) {
  return {
    status: "PENDING",
    provider: "mercadopago",
    paymentMethod: "MOCK",
    providerPaymentId: null,
    pixClaimedAt: null,
    pixIdempotencyKey: null,
    pixQrCode: null,
    pixExpiresAt: null,
    cardClaimedAt: null,
    cardIdempotencyKey: null,
    ...overrides,
  };
}

const livePix = {
  paymentMethod: "PIX",
  providerPaymentId: "mp_1",
  pixQrCode: "000201...",
  pixExpiresAt: new Date(NOW.getTime() + 30 * MIN),
};

describe("pendingChargeState", () => {
  it("sem nenhuma tentativa: none (pode receber o preço vigente)", () => {
    expect(pendingChargeState(order(), NOW)).toBe("none");
  });

  it("pedido do provedor mock (pagamento simulado criado junto): none", () => {
    expect(pendingChargeState(order({ provider: "mock", providerPaymentId: "mock_1" }), NOW)).toBe("none");
  });

  it("Pix gerado e ainda válido: live_pix (valor original mantido)", () => {
    expect(pendingChargeState(order(livePix), NOW)).toBe("live_pix");
  });

  it("Pix vencido há menos que a margem: ainda live_pix", () => {
    expect(pendingChargeState(order({ ...livePix, pixExpiresAt: new Date(NOW.getTime() - 5 * MIN) }), NOW)).toBe(
      "live_pix",
    );
  });

  it("Pix vencido há mais que a margem: none", () => {
    expect(pendingChargeState(order({ ...livePix, pixExpiresAt: new Date(NOW.getTime() - 11 * MIN) }), NOW)).toBe(
      "none",
    );
  });

  it("Pix sem data de vencimento conhecida: nunca é tratado como vencido", () => {
    expect(pendingChargeState(order({ ...livePix, pixExpiresAt: null }), NOW)).toBe("live_pix");
  });

  it("Pix sendo criado agora (reserva) ou ambíguo (chave sem QR): busy", () => {
    expect(pendingChargeState(order({ pixClaimedAt: NOW, pixIdempotencyKey: "k" }), NOW)).toBe("busy");
    expect(pendingChargeState(order({ pixIdempotencyKey: "k" }), NOW)).toBe("busy");
  });

  it("cartão em andamento, ambíguo ou aguardando webhook: busy", () => {
    expect(pendingChargeState(order({ cardClaimedAt: NOW, cardIdempotencyKey: "k" }), NOW)).toBe("busy");
    expect(pendingChargeState(order({ cardIdempotencyKey: "k" }), NOW)).toBe("busy");
    expect(pendingChargeState(order({ paymentMethod: "CARD", providerPaymentId: "mp_2" }), NOW)).toBe("busy");
  });

  it("pagamento real com método MOCK (estado inesperado) nunca é tratado como livre", () => {
    expect(pendingChargeState(order({ provider: "mercadopago", providerPaymentId: "mp_3" }), NOW)).not.toBe("none");
  });

  it("pedido fora de PENDING nunca é livre", () => {
    for (const status of ["PAID", "FAILED", "REFUNDED", "CHARGED_BACK", "EXPIRED", "CANCELLED"]) {
      expect(pendingChargeState(order({ status }), NOW)).toBe("busy");
    }
  });
});
