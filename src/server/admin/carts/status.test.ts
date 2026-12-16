import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: {} }));
const { cartSituation, publicAccess, summarizePayment } = await import("./status");

const NOW = new Date("2032-07-20T12:00:00Z");
const o = (status: string, provider = "mercadopago", paidAt: Date | null = null) => ({ status, provider, paidAt });

describe("cartSituation", () => {
  it("status gravados", () => {
    expect(cartSituation({ status: "DRAFT", expiresAt: null }, [], NOW)).toBe("draft");
    expect(cartSituation({ status: "AWAITING_PAYMENT", expiresAt: null }, [o("PENDING")], NOW)).toBe("awaiting_payment");
    expect(cartSituation({ status: "PAID", expiresAt: null }, [], NOW)).toBe("legacy_paid");
    expect(cartSituation({ status: "EXPIRED", expiresAt: null }, [], NOW)).toBe("legacy_expired");
    expect(cartSituation({ status: "CANCELLED", expiresAt: null }, [], NOW)).toBe("cancelled");
    expect(cartSituation({ status: "???", expiresAt: null }, [], NOW)).toBe("unknown");
  });

  it("publicada: expiração e estorno são calculados, como na rota pública", () => {
    const future = new Date("2033-01-01T00:00:00Z");
    const past = new Date("2032-07-19T00:00:00Z");
    expect(cartSituation({ status: "PUBLISHED", expiresAt: null }, [o("PAID")], NOW)).toBe("published");
    expect(cartSituation({ status: "PUBLISHED", expiresAt: future }, [o("PAID")], NOW)).toBe("published");
    expect(cartSituation({ status: "PUBLISHED", expiresAt: past }, [o("PAID")], NOW)).toBe("published_expired");
    expect(cartSituation({ status: "PUBLISHED", expiresAt: future }, [o("REFUNDED")], NOW)).toBe("published_suspended");
    // Um PAID restante mantém o acesso (estorno de cobrança duplicada).
    expect(cartSituation({ status: "PUBLISHED", expiresAt: future }, [o("REFUNDED"), o("PAID")], NOW)).toBe("published");
    // Expirada e estornada: a expiração é conferida antes, como em getPublicCart.
    expect(cartSituation({ status: "PUBLISHED", expiresAt: past }, [o("CHARGED_BACK")], NOW)).toBe("published_expired");
  });
});

describe("publicAccess", () => {
  it("sem slug nunca há acesso público", () => {
    expect(publicAccess("published", null)).toBe("not_published");
    expect(publicAccess("awaiting_payment", null)).toBe("not_published");
  });
  it("com slug, segue a situação", () => {
    expect(publicAccess("published", "s")).toBe("active");
    expect(publicAccess("published_expired", "s")).toBe("expired");
    expect(publicAccess("published_suspended", "s")).toBe("suspended");
    expect(publicAccess("legacy_paid", "s")).toBe("not_published");
  });
});

describe("summarizePayment", () => {
  it("prioridade: pago > chargeback > reembolso > pendente > sem aprovação > sem pedido", () => {
    expect(summarizePayment([]).state).toBe("none");
    expect(summarizePayment([o("FAILED"), o("EXPIRED")]).state).toBe("unpaid");
    expect(summarizePayment([o("FAILED"), o("PENDING")]).state).toBe("pending");
    expect(summarizePayment([o("PENDING"), o("REFUNDED")]).state).toBe("refunded");
    expect(summarizePayment([o("REFUNDED"), o("CHARGED_BACK")]).state).toBe("charged_back");
    expect(summarizePayment([o("CHARGED_BACK"), o("PAID")]).state).toBe("paid");
  });

  it("conta pedidos pagos (cobrança duplicada) e marca quando só houve pagamento de teste", () => {
    const paid = new Date();
    expect(summarizePayment([o("PAID", "mercadopago", paid), o("PAID", "mercadopago", paid)])).toMatchObject({
      paidCount: 2,
      orderCount: 2,
      onlyTestPayments: false,
    });
    expect(summarizePayment([o("PAID", "mock", paid)]).onlyTestPayments).toBe(true);
    expect(summarizePayment([o("PAID", "mock", paid), o("REFUNDED", "mercadopago", paid)]).onlyTestPayments).toBe(false);
    expect(summarizePayment([o("PENDING", "mock")]).onlyTestPayments).toBe(false);
  });
});
