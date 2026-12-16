/**
 * Testes de INTEGRAÇÃO dos indicadores do dashboard (banco real).
 *
 *   pnpm test:integration:pg17      (PostgreSQL 17 descartável)
 *
 * Os dados ficam em março de 2031 — um período que nenhum outro teste usa —,
 * então as contagens do período são só as deste arquivo, mesmo com outros
 * arquivos rodando em paralelo no mesmo banco. Tudo é apagado ao final.
 * Nunca aponte para um banco real.
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll, afterAll } from "vitest";

const RUN = process.env.RUN_DB_TESTS === "true" && !!process.env.DATABASE_URL;
const DB_TIMEOUT = 60_000;

/** Período: 10 a 12/03/2031 em São Paulo = [10/03 03:00Z, 13/03 03:00Z). */
const PERIOD_QUERY = { periodo: "personalizado", de: "2031-03-10", ate: "2031-03-12" };
const NOW = new Date("2031-03-20T15:00:00Z");
const START = new Date("2031-03-10T03:00:00.000Z");
const END = new Date("2031-03-13T03:00:00.000Z");
/** Meio-dia de São Paulo do dia `d` de março de 2031. */
const noon = (d: number) => new Date(Date.UTC(2031, 2, d, 15, 0, 0));
const ms = (date: Date, delta: number) => new Date(date.getTime() + delta);

const LIMITED = 1890;
const PERMANENT = 4890;

describe.skipIf(!RUN)("dashboard administrativo — indicadores (integração)", { timeout: DB_TIMEOUT }, () => {
  let prisma: typeof import("@/lib/db").prisma;
  let metrics: typeof import("@/server/admin/dashboard/metrics");
  let period: import("@/server/admin/dashboard/period").DashboardPeriod;
  const cartIds: string[] = [];

  type OrderSeed = {
    status: "PENDING" | "PAID" | "FAILED" | "REFUNDED" | "EXPIRED" | "CANCELLED" | "CHARGED_BACK";
    amount?: number;
    planType?: "LIMITED" | "PERMANENT";
    provider?: string;
    paidAt?: Date | null;
    createdAt?: Date;
    providerPaymentId?: string | null;
  };

  /** Cria uma cartinha (e seus pedidos) com datas explícitas. */
  async function seedCart(opts: {
    createdAt: Date;
    message?: string;
    publishedAt?: Date | null;
    orders?: OrderSeed[];
  }) {
    const cart = await prisma.cart.create({
      data: {
        editTokenHash: "x".repeat(64),
        title: "Título de teste",
        message: opts.message ?? "",
        recipientType: "outro",
        createdAt: opts.createdAt,
        status: opts.publishedAt ? "PUBLISHED" : opts.orders?.length ? "AWAITING_PAYMENT" : "DRAFT",
        publishedAt: opts.publishedAt ?? null,
        slug: opts.publishedAt ? `dash-${randomUUID()}` : null,
        planType: opts.publishedAt ? "LIMITED" : null,
      },
    });
    cartIds.push(cart.id);
    for (const o of opts.orders ?? []) {
      await prisma.order.create({
        data: {
          cartId: cart.id,
          customerName: "Cliente Fictício",
          customerEmail: "cliente@exemplo.test",
          planType: o.planType ?? "LIMITED",
          amount: o.amount ?? LIMITED,
          provider: o.provider ?? "mercadopago",
          paymentMethod: (o.provider ?? "mercadopago") === "mock" ? "MOCK" : "PIX",
          status: o.status,
          paidAt: o.paidAt ?? null,
          createdAt: o.createdAt ?? opts.createdAt,
          providerPaymentId: o.providerPaymentId === undefined ? null : o.providerPaymentId,
        },
      });
    }
    return cart;
  }

  let m: import("@/server/admin/dashboard/metrics").DashboardMetrics;

  beforeAll(async () => {
    if (process.env.APP_ENV === "production") throw new Error("integração nunca roda com APP_ENV=production");
    ({ prisma } = await import("@/lib/db"));
    metrics = await import("@/server/admin/dashboard/metrics");
    const { resolvePeriod } = await import("@/server/admin/dashboard/period");
    period = resolvePeriod(PERIOD_QUERY, NOW);
    expect(period.start.toISOString()).toBe(START.toISOString());
    expect(period.end.toISOString()).toBe(END.toISOString());

    // 1. Cartinha sem pedido (rascunho vazio) e uma com mensagem.
    await seedCart({ createdAt: noon(10) });
    await seedCart({ createdAt: noon(10), message: "Uma mensagem" });

    // 2. Pagamento pendente: um com Pix gerado, outro sem tentativa ainda.
    await seedCart({
      createdAt: noon(11),
      message: "m",
      orders: [{ status: "PENDING", providerPaymentId: `mp-${randomUUID()}` }],
    });
    await seedCart({ createdAt: noon(11), message: "m", orders: [{ status: "PENDING", planType: "PERMANENT", amount: PERMANENT }] });

    // 3. Um pagamento aprovado (Para Sempre).
    await seedCart({
      createdAt: noon(9),
      message: "m",
      publishedAt: noon(10),
      orders: [{ status: "PAID", planType: "PERMANENT", amount: PERMANENT, paidAt: noon(10) }],
    });

    // 4. Cobranças duplicadas: dois pedidos aprovados da mesma cartinha.
    await seedCart({
      createdAt: noon(9),
      message: "m",
      publishedAt: noon(10),
      orders: [
        { status: "PAID", paidAt: noon(10) },
        { status: "PAID", planType: "PERMANENT", amount: PERMANENT, paidAt: noon(11) },
      ],
    });

    // 5. Reembolsado (aprovado no dia 11) e 6. chargeback (aprovado no dia 12).
    await seedCart({
      createdAt: noon(11),
      message: "m",
      publishedAt: noon(11),
      orders: [{ status: "REFUNDED", paidAt: noon(11) }],
    });
    await seedCart({
      createdAt: noon(12),
      message: "m",
      publishedAt: noon(12),
      orders: [{ status: "CHARGED_BACK", planType: "PERMANENT", amount: PERMANENT, paidAt: noon(12) }],
    });

    // 7. Pedido mock aprovado (cartinha publicada só com pagamento de teste).
    await seedCart({
      createdAt: noon(10),
      message: "m",
      publishedAt: noon(10),
      orders: [{ status: "PAID", provider: "mock", paidAt: noon(10) }],
    });
    // Mock pendente: não conta como pendente real.
    await seedCart({ createdAt: noon(10), message: "m", orders: [{ status: "PENDING", provider: "mock" }] });

    // 8. Reembolsado sem aprovação registrada (PENDING → REFUNDED).
    await seedCart({ createdAt: noon(12), message: "m", orders: [{ status: "REFUNDED", paidAt: null }] });

    // 9. Falhas, expirados e cancelados não contam em nada além de "criadas".
    await seedCart({
      createdAt: noon(12),
      message: "m",
      orders: [
        { status: "FAILED" },
        { status: "EXPIRED", createdAt: noon(12) },
        { status: "CANCELLED", createdAt: noon(12) },
      ],
    });

    // 10. Limites do período (cada um numa cartinha criada fora do período).
    await seedCart({ createdAt: noon(1), orders: [{ status: "PAID", paidAt: START, createdAt: noon(1) }], publishedAt: START });
    await seedCart({ createdAt: noon(1), orders: [{ status: "PAID", paidAt: ms(END, -1), createdAt: noon(1) }], publishedAt: ms(END, -1) });
    await seedCart({ createdAt: noon(1), orders: [{ status: "PAID", paidAt: END, createdAt: noon(1) }], publishedAt: END });
    await seedCart({ createdAt: noon(1), orders: [{ status: "PAID", paidAt: ms(START, -1), createdAt: noon(1) }], publishedAt: ms(START, -1) });

    // 11. Primeira aprovação ANTES do período e uma segunda cobrança dentro:
    // a cobrança entra na receita, mas não vira uma venda nova.
    await seedCart({
      createdAt: noon(1),
      publishedAt: noon(2),
      orders: [
        { status: "PAID", paidAt: noon(2), createdAt: noon(1) },
        { status: "PAID", paidAt: noon(12), createdAt: noon(1) },
      ],
    });

    // Cartinha criada exatamente no limite final (fora) e no inicial (dentro).
    await seedCart({ createdAt: END });
    await seedCart({ createdAt: START });

    m = await metrics.loadDashboardMetrics(period);
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.order.deleteMany({ where: { cartId: { in: cartIds } } });
    await prisma.cart.deleteMany({ where: { id: { in: cartIds } } });
  });

  it("cartinhas criadas: pela data de criação, com o limite final exclusivo", () => {
    // 2 (sem pedido) + 2 (pendentes) + 1 (reembolsado) + 1 (chargeback) + 2 (mock)
    // + 1 (reembolso sem aprovação) + 1 (falhas) + 1 (criada em START)
    expect(m.carts.created).toBe(11);
    expect(m.carts.createdWithMessage).toBe(9);
  });

  it("cartinhas publicadas: pela data de publicação; as só-mock são indicadas", () => {
    // dia 10: aprovado, duplicado, mock · dia 11: reembolsado · dia 12: chargeback
    // limites: START e END-1ms dentro; END e START-1ms fora.
    expect(m.carts.published).toBe(7);
    expect(m.carts.publishedViaMockOnly).toBe(1);
  });

  it("vendas: cartinhas distintas pela primeira aprovação real; duplicadas contam uma vez", () => {
    // aprovado, duplicado, reembolsado, chargeback, START, END-1ms. Não contam:
    // mock, sem aprovação, END, START-1ms e a 2ª cobrança de uma venda anterior.
    expect(m.sales.cartsSold).toBe(6);
    expect(m.sales.cartsWithDuplicateCharges).toBe(1);
  });

  it("pagamentos aprovados: transações reais, inclusive a 2ª cobrança de uma venda anterior", () => {
    // aprovado, duplicado (2), reembolsado, chargeback, START, END-1ms, 2ª cobrança
    expect(m.sales.approvedPayments).toBe(8);
  });

  it("receita bruta: soma dos aprovados reais, inclusive os depois reembolsados; sem mock", () => {
    const expected =
      PERMANENT + // aprovado
      LIMITED + PERMANENT + // duplicado
      LIMITED + // reembolsado
      PERMANENT + // chargeback
      LIMITED + LIMITED + // limites dentro
      LIMITED; // 2ª cobrança
    expect(m.revenue.grossCents).toBe(expected);
  });

  it("reembolsos e chargebacks: quantidade e valor; o sem aprovação fica fora e é sinalizado", () => {
    expect(m.refunds.refundedCount).toBe(1);
    expect(m.refunds.refundedCents).toBe(LIMITED);
    expect(m.refunds.chargebackCount).toBe(1);
    expect(m.refunds.chargebackCents).toBe(PERMANENT);
    expect(m.refunds.withoutApprovalCount).toBe(1);
    expect(m.revenue.reversedCents).toBe(LIMITED + PERMANENT);
    expect(m.revenue.netCents).toBe(m.revenue.grossCents - LIMITED - PERMANENT);
  });

  it("pedidos pendentes: só reais, pela data de criação do pedido", () => {
    expect(m.pending.orders).toBe(2);
    expect(m.pending.withCharge).toBe(1);
    expect(m.pending.cents).toBe(LIMITED + PERMANENT);
  });

  it("pedido mock: contado à parte, nunca na receita", () => {
    expect(m.mock.approvedPayments).toBe(1);
  });

  it("receita por dia: dias de São Paulo, com zeros nos dias sem venda", () => {
    expect(m.daily.map((d) => d.day)).toEqual(["2031-03-10", "2031-03-11", "2031-03-12"]);
    // 10: START, aprovado (P), duplicado 1ª (L) · 11: duplicado 2ª (P), reembolsado (L)
    // 12: chargeback (P), END-1ms (02:59 do dia 13 em UTC = 23:59 do dia 12), 2ª cobrança (L)
    expect(m.daily[0]).toEqual({ day: "2031-03-10", cents: LIMITED + PERMANENT + LIMITED, payments: 3 });
    expect(m.daily[1]).toEqual({ day: "2031-03-11", cents: PERMANENT + LIMITED, payments: 2 });
    expect(m.daily[2]).toEqual({ day: "2031-03-12", cents: PERMANENT + LIMITED + LIMITED, payments: 3 });
    expect(m.daily.reduce((s, d) => s + d.cents, 0)).toBe(m.revenue.grossCents);
  });

  it("período sem nenhum dado: tudo zero, dias preenchidos", async () => {
    const { resolvePeriod } = await import("@/server/admin/dashboard/period");
    const empty = await metrics.loadDashboardMetrics(
      resolvePeriod({ periodo: "personalizado", de: "2031-04-01", ate: "2031-04-02" }, NOW),
    );
    expect(empty.revenue).toEqual({ grossCents: 0, reversedCents: 0, netCents: 0 });
    expect(empty.sales.cartsSold).toBe(0);
    expect(empty.daily).toEqual([
      { day: "2031-04-01", cents: 0, payments: 0 },
      { day: "2031-04-02", cents: 0, payments: 0 },
    ]);
  });

  it("atividade recente: só campos não pessoais", async () => {
    const activity = await metrics.loadRecentActivity({ orders: 50, publications: 50 });
    for (const o of activity.orders) {
      expect(Object.keys(o).sort()).toEqual(
        ["amountCents", "createdAt", "isMock", "paidAt", "paymentMethod", "planType", "ref", "status"].sort(),
      );
      expect(o.ref).toHaveLength(8);
    }
    for (const p of activity.publications) {
      expect(Object.keys(p).sort()).toEqual(["expiresAt", "planType", "publishedAt", "ref"]);
    }
    expect(JSON.stringify(activity)).not.toContain("cliente@exemplo.test");
    expect(JSON.stringify(activity)).not.toContain("Cliente Fictício");
  });
});
