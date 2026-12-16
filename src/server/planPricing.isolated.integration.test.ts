/**
 * Testes de INTEGRAÇÃO da gestão de preços (docs/0013), com PostgreSQL real.
 *
 *   RUN_DB_TESTS=true pnpm test        (ou: pnpm test:integration:pg17)
 *
 * Mudam o preço GLOBAL dos planos, então rodam no projeto `isolated-db` do
 * vitest: depois de todos os outros testes e um arquivo por vez (ver
 * vitest.config.ts). Cada teste apaga as versões de preço que criou; o banco
 * volta ao estado "sem preço cadastrado" (fallback da configuração).
 *
 * O provedor de pagamento é sempre falso: nenhum Mercado Pago é chamado, e o
 * provedor falso falha o teste se for chamado onde não deveria.
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";

const RUN = process.env.RUN_DB_TESTS === "true" && !!process.env.DATABASE_URL;
const DB_TIMEOUT = 60_000;
const RUN_ID = randomUUID().slice(0, 8);
const MIN = 60_000;

/** Fallback deterministicamente fixado neste arquivo (independe do .env.local). */
const CONFIG_LIMITED = 1890;
const CONFIG_PERMANENT = 4890;

interface ProviderCall {
  method: string;
  amount: number;
}

describe.skipIf(!RUN)("Gestão de preços — integração com PostgreSQL", { timeout: DB_TIMEOUT }, () => {
  let prisma: typeof import("@/lib/db").prisma;
  let cartService: typeof import("@/server/cartService");
  let orderService: typeof import("@/server/orderService");
  let pricing: typeof import("@/server/pricing/planPrices");
  let adminPrices: typeof import("@/server/admin/planPrices");
  let ApiError: typeof import("@/server/errors").ApiError;
  let providerCalls: ProviderCall[];
  let providerBehaviour: (call: ProviderCall) => Promise<unknown>;
  const cartIds: string[] = [];

  beforeAll(async () => {
    // Recusa rodar num banco que já tem preços cadastrados: estes testes os
    // apagam ao final. Só um banco descartável começa sem nenhuma versão.
    const { prisma: db } = await import("@/lib/db");
    const existing = await db.planPrice.count();
    await db.$disconnect();
    if (existing > 0) {
      throw new Error(`Banco com ${existing} preço(s) cadastrado(s): use um banco descartável (pnpm test:integration:pg17).`);
    }
  });

  beforeEach(async () => {
    vi.resetModules();
    vi.stubEnv("PLAN_LIMITED_PRICE", String(CONFIG_LIMITED));
    vi.stubEnv("PLAN_PERMANENT_PRICE", String(CONFIG_PERMANENT));
    vi.stubEnv("EMAIL_MODE", "mock");
    providerCalls = [];
    providerBehaviour = async (call) => {
      throw new Error(`Provedor chamado sem o teste esperar: ${JSON.stringify(call)}`);
    };
    vi.doMock("@/server/payment", async (importOriginal) => {
      const actual = await importOriginal<typeof import("@/server/payment")>();
      return {
        ...actual,
        getPaymentProvider: () => ({
          name: "mercadopago",
          async createPayment(input: { method: string; amount: number }) {
            const call = { method: input.method, amount: input.amount };
            providerCalls.push(call);
            return providerBehaviour(call);
          },
          async getPaymentStatus() {
            return "pending" as const;
          },
        }),
      };
    });
    ({ prisma } = await import("@/lib/db"));
    cartService = await import("@/server/cartService");
    orderService = await import("@/server/orderService");
    pricing = await import("@/server/pricing/planPrices");
    adminPrices = await import("@/server/admin/planPrices");
    ({ ApiError } = await import("@/server/errors"));
  });

  afterEach(async () => {
    for (const cartId of cartIds.splice(0)) {
      const orders = await prisma.order.findMany({ where: { cartId }, select: { id: true } });
      const orderIds = orders.map((o) => o.id);
      if (orderIds.length) {
        await prisma.paymentEvent.deleteMany({ where: { orderId: { in: orderIds } } });
        await prisma.emailDelivery.deleteMany({ where: { orderId: { in: orderIds } } });
      }
      await prisma.order.deleteMany({ where: { cartId } });
      await prisma.cart.deleteMany({ where: { id: cartId } });
    }
    await prisma.order.updateMany({ where: { planPriceId: { not: null } }, data: { planPriceId: null } });
    await prisma.planPrice.deleteMany({});
    await prisma.adminAuditLog.deleteMany({
      where: { action: { in: ["plan_price_changed", "plan_price_change_rejected"] } },
    });
    await prisma.$disconnect();
    vi.doUnmock("@/server/payment");
    vi.unstubAllEnvs();
  }, DB_TIMEOUT);

  // --- auxiliares -------------------------------------------------------------

  const SESSION_A = `sess_a_${RUN_ID}`;
  const SESSION_B = `sess_b_${RUN_ID}`;

  function change(planType: "LIMITED" | "PERMANENT", amountCents: number, expectedVersion: number, sessionId = SESSION_A) {
    return adminPrices.changePlanPrice({ planType, amountCents, expectedVersion, sessionId });
  }

  async function draft(label: string) {
    const { cart, editToken } = await cartService.createDraft({
      recipientType: "amigo",
      title: label,
      message: "Mensagem de teste de preços",
      senderName: "Testador",
    });
    cartIds.push(cart.id);
    return { cart, editToken };
  }

  function order(editToken: string, cartId: string, planType: "LIMITED" | "PERMANENT", expectedAmountCents?: number) {
    return orderService.createOrder(editToken, {
      cartId,
      planType,
      customerName: "Comprador",
      customerEmail: `precos.${RUN_ID}@example.com`,
      acceptTerms: true,
      ...(expectedAmountCents !== undefined ? { expectedAmountCents } : {}),
    });
  }

  /** Estado de um pedido logo depois de `recordPaymentAttempt` gravar um Pix válido. */
  async function issuePix(orderId: string, expiresInMs = 30 * MIN) {
    const providerPaymentId = `mp_pix_${orderId}`;
    await prisma.order.update({
      where: { id: orderId },
      data: {
        paymentMethod: "PIX",
        provider: "mercadopago",
        providerPaymentId,
        pixQrCode: `qr_${orderId}`,
        pixQrCodeBase64: "base64",
        pixExpiresAt: new Date(Date.now() + expiresInMs),
      },
    });
    return providerPaymentId;
  }

  async function expectApiError(promise: Promise<unknown>, code: string) {
    const err = await promise.then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ApiError);
    expect((err as InstanceType<typeof ApiError>).code).toBe(code);
    return err as InstanceType<typeof ApiError>;
  }

  // --- 1. Preço vigente e fallback ---------------------------------------------

  it("sem preço cadastrado: vale a configuração (versão 0) para os dois planos", async () => {
    const prices = await pricing.getCurrentPlanPrices();
    expect(prices.LIMITED).toMatchObject({ amountCents: CONFIG_LIMITED, version: 0, source: "config", priceId: null });
    expect(prices.PERMANENT).toMatchObject({ amountCents: CONFIG_PERMANENT, version: 0, source: "config" });
    expect(await pricing.getPublicPlanPrices()).toEqual({
      LIMITED: { type: "LIMITED", amountCents: CONFIG_LIMITED, currency: "BRL" },
      PERMANENT: { type: "PERMANENT", amountCents: CONFIG_PERMANENT, currency: "BRL" },
    });
  });

  it("altera só o plano escolhido, grava a versão e a auditoria na mesma operação", async () => {
    const result = await change("LIMITED", 2490, 0);
    expect(result.kind).toBe("created");
    if (result.kind !== "created") return;
    expect(result.previous).toMatchObject({ amountCents: CONFIG_LIMITED, source: "config", version: 0 });
    expect(result.current).toMatchObject({ amountCents: 2490, version: 1, source: "database" });

    const prices = await pricing.getCurrentPlanPrices();
    expect(prices.LIMITED).toMatchObject({ amountCents: 2490, version: 1, source: "database", priceId: result.current.priceId });
    expect(prices.PERMANENT).toMatchObject({ amountCents: CONFIG_PERMANENT, version: 0, source: "config" });

    const row = await prisma.planPrice.findUniqueOrThrow({ where: { id: result.current.priceId! } });
    expect(row).toMatchObject({ planType: "LIMITED", amountCents: 2490, currency: "BRL", version: 1, createdBySessionId: SESSION_A });

    const audits = await prisma.adminAuditLog.findMany({ where: { action: "plan_price_changed" } });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ sessionId: SESSION_A, targetType: "plan_price", targetId: row.id });
    expect(audits[0].metadata).toEqual({
      result: "created",
      planType: "LIMITED",
      fromCents: CONFIG_LIMITED,
      fromSource: "config",
      fromVersion: 0,
      toCents: 2490,
      toVersion: 1,
      currency: "BRL",
    });
    // Nada sensível na auditoria.
    expect(JSON.stringify(audits[0])).not.toMatch(/token|senha|password|cookie/i);

    // A configuração deixa de valer para o plano cadastrado.
    vi.stubEnv("PLAN_LIMITED_PRICE", "9990");
    expect((await pricing.getCurrentPlanPrice("LIMITED")).amountCents).toBe(2490);
  });

  it("cada alteração é uma versão nova; as anteriores nunca mudam; o histórico mostra de→para", async () => {
    const v1 = await change("PERMANENT", 5490, 0);
    const v2 = await change("PERMANENT", 5990, 1);
    const l1 = await change("LIMITED", 2190, 0);
    expect([v1.kind, v2.kind, l1.kind]).toEqual(["created", "created", "created"]);

    const rows = await prisma.planPrice.findMany({ where: { planType: "PERMANENT" }, orderBy: { version: "asc" } });
    expect(rows.map((r) => [r.version, r.amountCents])).toEqual([
      [1, 5490],
      [2, 5990],
    ]);
    expect((await pricing.getCurrentPlanPrice("PERMANENT")).amountCents).toBe(5990);

    const history = await adminPrices.listPlanPriceHistory();
    expect(history.map((h) => [h.planType, h.version, h.previousCents, h.amountCents, h.previousSource])).toEqual([
      ["LIMITED", 1, CONFIG_LIMITED, 2190, "config"],
      ["PERMANENT", 2, 5490, 5990, "database"],
      ["PERMANENT", 1, CONFIG_PERMANENT, 5490, "config"],
    ]);
    expect(history[0].sessionRef).toBe(SESSION_A.slice(-6));
  });

  it.each([
    ["zero", 0],
    ["negativo", -1890],
    ["fração de centavo", 2490.5],
    ["abaixo do mínimo", 499],
    ["acima do máximo", 50_001],
    ["não numérico", Number.NaN],
  ])("valor inválido (%s) é recusado e nada é gravado", async (_label, cents) => {
    await expectApiError(change("LIMITED", cents, 0), "invalid");
    expect(await prisma.planPrice.count()).toBe(0);
    expect(await prisma.adminAuditLog.count({ where: { action: "plan_price_changed" } })).toBe(0);
  });

  it("repetir o preço vigente é recusado, exceto para registrar no painel o valor da configuração", async () => {
    const first = await change("LIMITED", CONFIG_LIMITED, 0); // registra o fallback como versão 1
    expect(first.kind).toBe("created");
    await expectApiError(change("LIMITED", CONFIG_LIMITED, 1), "invalid");
    expect(await prisma.planPrice.count()).toBe(1);
  });

  // --- 2. Concorrência, duplo clique e retry ----------------------------------

  it("duas alterações concorrentes a partir da mesma versão: só uma vale, a outra recebe conflito", async () => {
    const results = await Promise.allSettled([change("LIMITED", 2490, 0, SESSION_A), change("LIMITED", 2990, 0, SESSION_B)]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect((failed[0] as PromiseRejectedResult).reason).toMatchObject({ code: "conflict" });

    const rows = await prisma.planPrice.findMany({ where: { planType: "LIMITED" } });
    expect(rows).toHaveLength(1);
    expect(rows[0].version).toBe(1);
    const rejected = await prisma.adminAuditLog.findMany({ where: { action: "plan_price_change_rejected" } });
    expect(rejected).toHaveLength(1);
    expect(rejected[0].metadata).toMatchObject({ result: "version_conflict", expectedVersion: 0, currentVersion: 1 });
  });

  it("duplo clique (mesma alteração em paralelo) cria uma única versão", async () => {
    const results = await Promise.all([change("LIMITED", 2490, 0), change("LIMITED", 2490, 0), change("LIMITED", 2490, 0)]);
    expect(results.map((r) => r.kind).sort()).toEqual(["already_applied", "already_applied", "created"]);
    expect(await prisma.planPrice.count()).toBe(1);
    expect(await prisma.adminAuditLog.count({ where: { action: "plan_price_changed" } })).toBe(1);
  });

  it("retry depois do sucesso não cria outra versão", async () => {
    await change("LIMITED", 2490, 0);
    const retry = await change("LIMITED", 2490, 0);
    expect(retry.kind).toBe("already_applied");
    expect(await prisma.planPrice.count()).toBe(1);
    const rejected = await prisma.adminAuditLog.findFirstOrThrow({ where: { action: "plan_price_change_rejected" } });
    expect(rejected.metadata).toMatchObject({ result: "already_applied" });
  });

  it("tela desatualizada (outra sessão mudou antes) recebe conflito; versão forjada à frente também", async () => {
    await change("LIMITED", 2490, 0, SESSION_A);
    await expectApiError(change("LIMITED", 2990, 0, SESSION_B), "conflict");
    // Mesma sessão, mas valor diferente do já gravado: não é retry, é conflito.
    await expectApiError(change("LIMITED", 2990, 0, SESSION_A), "conflict");
    // Versão inventada à frente da vigente não abre buraco na sequência.
    await expectApiError(change("LIMITED", 2990, 5, SESSION_A), "conflict");
    const rows = await prisma.planPrice.findMany({ where: { planType: "LIMITED" } });
    expect(rows.map((r) => r.version)).toEqual([1]);
  });

  // --- 3. Pedidos novos e antigos ----------------------------------------------

  it("pedido novo recebe o preço vigente e guarda a versão usada", async () => {
    const changed = await change("LIMITED", 2490, 0);
    const { cart, editToken } = await draft("pedido-novo");
    const created = await order(editToken, cart.id, "LIMITED", 2490);
    expect(created.amount).toBe(2490);
    const row = await prisma.order.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.planPriceId).toBe(changed.current.priceId);
    expect(row.currency).toBe("BRL");
  });

  it("pedido com o preço da configuração fica sem versão (planPriceId nulo)", async () => {
    const { cart, editToken } = await draft("pedido-fallback");
    const created = await order(editToken, cart.id, "PERMANENT");
    expect(created.amount).toBe(CONFIG_PERMANENT);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: created.id } })).planPriceId).toBeNull();
  });

  it("o valor enviado pelo navegador nunca define a cobrança", async () => {
    await change("LIMITED", 2490, 0);
    const { cart, editToken } = await draft("valor-forjado");
    const created = await orderService.createOrder(editToken, {
      cartId: cart.id,
      planType: "LIMITED",
      customerName: "Comprador",
      customerEmail: `forjado.${RUN_ID}@example.com`,
      acceptTerms: true,
      // @ts-expect-error simula payload malicioso tentando forçar o valor
      amount: 100,
    });
    expect(created.amount).toBe(2490);
  });

  it("pedidos antigos (pago e com Pix emitido) mantêm o valor original depois da alteração", async () => {
    const paidDraft = await draft("antigo-pago");
    const paid = await order(paidDraft.editToken, paidDraft.cart.id, "LIMITED");
    await prisma.order.update({ where: { id: paid.id }, data: { status: "PAID", paidAt: new Date() } });

    const pixDraft = await draft("antigo-pix");
    const withPix = await order(pixDraft.editToken, pixDraft.cart.id, "LIMITED");
    await issuePix(withPix.id);

    await change("LIMITED", 2490, 0);

    expect((await prisma.order.findUniqueOrThrow({ where: { id: paid.id } })).amount).toBe(CONFIG_LIMITED);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: withPix.id } })).amount).toBe(CONFIG_LIMITED);
  });

  // --- 4. Pedido pendente que volta ao checkout -------------------------------

  it("pendente sem cobrança: ao voltar, o MESMO pedido recebe o preço vigente", async () => {
    const { cart, editToken } = await draft("pendente-sem-cobranca");
    const before = await order(editToken, cart.id, "LIMITED", CONFIG_LIMITED);
    const changed = await change("LIMITED", 2490, 0);

    const after = await order(editToken, cart.id, "LIMITED", 2490);
    expect(after.id).toBe(before.id);
    expect(after.amount).toBe(2490);
    expect(await prisma.order.count({ where: { cartId: cart.id } })).toBe(1);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: after.id } })).planPriceId).toBe(changed.current.priceId);
  });

  it("preço mudou entre a exibição e a confirmação: 409 price_changed e nada é gravado", async () => {
    // Pedido novo.
    await change("LIMITED", 2490, 0);
    const fresh = await draft("divergencia-novo");
    await expectApiError(order(fresh.editToken, fresh.cart.id, "LIMITED", CONFIG_LIMITED), "price_changed");
    expect(await prisma.order.count({ where: { cartId: fresh.cart.id } })).toBe(0);

    // Pedido pendente que seria atualizado.
    const pending = await draft("divergencia-pendente");
    const p = await order(pending.editToken, pending.cart.id, "LIMITED", 2490);
    await change("LIMITED", 2990, 1);
    const err = await expectApiError(order(pending.editToken, pending.cart.id, "LIMITED", 2490), "price_changed");
    expect(err.status).toBe(409);
    expect(err.message).toContain("29,90");
    expect((await prisma.order.findUniqueOrThrow({ where: { id: p.id } })).amount).toBe(2490);

    // Com o valor novo confirmado, segue.
    const ok = await order(pending.editToken, pending.cart.id, "LIMITED", 2990);
    expect(ok).toMatchObject({ id: p.id, amount: 2990 });
  });

  it("Pix emitido antes da alteração: o pedido e o QR mantêm o valor, e o webhook aprova o valor antigo", async () => {
    const { cart, editToken } = await draft("pix-antigo");
    const created = await order(editToken, cart.id, "LIMITED");
    const paymentId = await issuePix(created.id);
    await change("LIMITED", 2490, 0);

    // Cliente volta ao checkout com a tela nova (2490): recebe o MESMO pedido, valor mantido.
    const back = await order(editToken, cart.id, "LIMITED", 2490);
    expect(back).toMatchObject({ id: created.id, amount: CONFIG_LIMITED });

    // Pedir o Pix de novo reaproveita o QR existente: o provedor não é chamado.
    const pix = await orderService.createPixPaymentAttempt(created.id, editToken);
    expect(pix.pix.qrCode).toBe(`qr_${created.id}`);
    expect(pix.order.amount).toBe(CONFIG_LIMITED);
    expect(providerCalls).toHaveLength(0);

    const outcome = await orderService.applyMercadoPagoWebhook({
      provider: "mercadopago",
      providerEventId: `evt_pix_antigo_${RUN_ID}`,
      providerPaymentId: paymentId,
      externalReference: created.id,
      status: "approved",
      statusDetail: "accredited",
      type: "payment",
      transactionAmount: CONFIG_LIMITED / 100,
      currencyId: "BRL",
      paymentMethodId: "pix",
      paymentTypeId: "bank_transfer",
    });
    expect(outcome).toEqual({ kind: "applied", internalStatus: "PAID" });
    const row = await prisma.order.findUniqueOrThrow({ where: { id: created.id }, include: { cart: true } });
    expect(row.status).toBe("PAID");
    expect(row.amount).toBe(CONFIG_LIMITED);
    expect(row.cart.status).toBe("PUBLISHED");
    expect(row.cart.planType).toBe("LIMITED");
    expect(await prisma.order.count({ where: { cartId: cart.id } })).toBe(1);
  });

  it("webhook com o valor NOVO para um Pix emitido com o valor antigo continua sendo recusado", async () => {
    const { cart, editToken } = await draft("pix-valor-novo");
    const created = await order(editToken, cart.id, "LIMITED");
    const paymentId = await issuePix(created.id);
    await change("LIMITED", 2490, 0);
    const outcome = await orderService.applyMercadoPagoWebhook({
      provider: "mercadopago",
      providerEventId: `evt_pix_novo_${RUN_ID}`,
      providerPaymentId: paymentId,
      externalReference: created.id,
      status: "approved",
      statusDetail: "accredited",
      type: "payment",
      transactionAmount: 24.9,
      currencyId: "BRL",
      paymentMethodId: "pix",
      paymentTypeId: "bank_transfer",
    });
    expect(outcome).toMatchObject({ kind: "amount_mismatch" });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: created.id } })).status).toBe("PENDING");
  });

  it("cartão iniciado antes da alteração: o pedido mantém o valor e não troca de plano", async () => {
    const { cart, editToken } = await draft("cartao-antigo");
    const created = await order(editToken, cart.id, "LIMITED");
    await prisma.order.update({
      where: { id: created.id },
      data: { cardClaimedAt: new Date(), cardIdempotencyKey: `key_${RUN_ID}`, cardTokenFingerprint: "fp" },
    });
    await change("LIMITED", 2490, 0);

    const back = await order(editToken, cart.id, "LIMITED", 2490);
    expect(back).toMatchObject({ id: created.id, amount: CONFIG_LIMITED });

    await expectApiError(order(editToken, cart.id, "PERMANENT"), "conflict");
    expect(await prisma.order.count({ where: { cartId: cart.id } })).toBe(1);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: created.id } })).planType).toBe("LIMITED");
  });

  it("cartão aguardando o webhook (cobrança criada) também mantém valor e bloqueia a troca de plano", async () => {
    const { cart, editToken } = await draft("cartao-webhook");
    const created = await order(editToken, cart.id, "LIMITED");
    await prisma.order.update({
      where: { id: created.id },
      data: { paymentMethod: "CARD", providerPaymentId: `mp_card_${created.id}` },
    });
    await change("LIMITED", 2490, 0);
    expect(await order(editToken, cart.id, "LIMITED")).toMatchObject({ id: created.id, amount: CONFIG_LIMITED });
    await expectApiError(order(editToken, cart.id, "PERMANENT"), "conflict");
  });

  it("troca de plano sem cobrança: o mesmo pedido passa ao novo plano e ao preço dele", async () => {
    await change("PERMANENT", 5990, 0);
    const { cart, editToken } = await draft("troca-sem-cobranca");
    const first = await order(editToken, cart.id, "LIMITED");
    const switched = await order(editToken, cart.id, "PERMANENT", 5990);
    expect(switched).toMatchObject({ id: first.id, planType: "PERMANENT", amount: 5990 });
    expect(await prisma.order.count({ where: { cartId: cart.id } })).toBe(1);
    expect((await prisma.cart.findUniqueOrThrow({ where: { id: cart.id } })).planType).toBe("PERMANENT");
  });

  it("troca de plano com Pix gerado: o Pix antigo fica intocado e nasce um pedido novo com o preço vigente", async () => {
    const { cart, editToken } = await draft("troca-com-pix");
    const first = await order(editToken, cart.id, "LIMITED");
    await issuePix(first.id);
    await change("PERMANENT", 5990, 0);

    const second = await order(editToken, cart.id, "PERMANENT", 5990);
    expect(second.id).not.toBe(first.id);
    expect(second).toMatchObject({ planType: "PERMANENT", amount: 5990 });
    const old = await prisma.order.findUniqueOrThrow({ where: { id: first.id } });
    expect(old).toMatchObject({ planType: "LIMITED", amount: CONFIG_LIMITED, status: "PENDING", pixQrCode: `qr_${first.id}` });

    // Voltar de novo não cria um terceiro pedido.
    const again = await order(editToken, cart.id, "PERMANENT", 5990);
    expect(again.id).toBe(second.id);
    expect(await prisma.order.count({ where: { cartId: cart.id } })).toBe(2);
  });

  it("Pix vencido há mais que a margem: o pedido abandonado recebe o preço vigente ao voltar", async () => {
    const { cart, editToken } = await draft("pix-vencido");
    const created = await order(editToken, cart.id, "LIMITED");
    await issuePix(created.id, -60 * MIN);
    await change("LIMITED", 2490, 0);
    expect(await order(editToken, cart.id, "LIMITED", 2490)).toMatchObject({ id: created.id, amount: 2490 });
  });

  it("Pix vencido há pouco (dentro da margem) ainda mantém o valor", async () => {
    const { cart, editToken } = await draft("pix-recem-vencido");
    const created = await order(editToken, cart.id, "LIMITED");
    await issuePix(created.id, -2 * MIN);
    await change("LIMITED", 2490, 0);
    expect(await order(editToken, cart.id, "LIMITED", 2490)).toMatchObject({ id: created.id, amount: CONFIG_LIMITED });
  });

  it("vários envios simultâneos depois da alteração não criam pedidos duplicados", async () => {
    const { cart, editToken } = await draft("simultaneos");
    const created = await order(editToken, cart.id, "LIMITED");
    await change("LIMITED", 2490, 0);
    const results = await Promise.allSettled([1, 2, 3].map(() => order(editToken, cart.id, "LIMITED", 2490)));
    for (const r of results) {
      if (r.status === "fulfilled") expect(r.value).toMatchObject({ id: created.id, amount: 2490 });
      else expect(r.reason).toMatchObject({ code: "conflict" }); // perdeu a corrida da atualização condicional
    }
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
    expect(await prisma.order.count({ where: { cartId: cart.id } })).toBe(1);
  });

  // --- 5. Tentativas de pagamento ----------------------------------------------

  it("Pix novo é criado com o valor do pedido (o preço vigente já aplicado)", async () => {
    const { cart, editToken } = await draft("pix-novo");
    await order(editToken, cart.id, "LIMITED");
    await change("LIMITED", 2490, 0);
    const repriced = await order(editToken, cart.id, "LIMITED", 2490);

    providerBehaviour = async () => ({
      providerPaymentId: `mp_novo_${repriced.id}`,
      status: "pending",
      pix: { qrCode: "qr_novo", qrCodeBase64: "b64", expiresAt: new Date(Date.now() + 30 * MIN).toISOString() },
    });
    const pix = await orderService.createPixPaymentAttempt(repriced.id, editToken);
    expect(providerCalls).toEqual([{ method: "PIX", amount: 2490 }]);
    expect(pix.order.amount).toBe(2490);
  });

  it("cartão com valor exibido diferente do pedido: 409 price_changed, sem reserva e sem cobrança", async () => {
    const { cart, editToken } = await draft("cartao-divergente");
    const created = await order(editToken, cart.id, "LIMITED");
    await change("LIMITED", 2490, 0);
    const repriced = await order(editToken, cart.id, "LIMITED", 2490);
    expect(repriced.id).toBe(created.id);

    const card = { token: "tok_card", installments: 1, paymentMethodId: "visa" };
    // O formulário do cartão ainda mostrava o valor antigo (outra aba).
    await expectApiError(orderService.createCardPaymentAttempt(created.id, editToken, card, CONFIG_LIMITED), "price_changed");
    expect(providerCalls).toHaveLength(0);
    const row = await prisma.order.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.cardIdempotencyKey).toBeNull();
    expect(row.cardClaimedAt).toBeNull();

    // Com o valor certo, a cobrança usa exatamente o valor do pedido.
    providerBehaviour = async () => ({ providerPaymentId: `mp_card_ok_${created.id}`, status: "pending" });
    await orderService.createCardPaymentAttempt(created.id, editToken, card, 2490);
    expect(providerCalls).toEqual([{ method: "CARD", amount: 2490 }]);
  });

  it("depois que uma cobrança começa, o pedido não pode mais mudar de valor", async () => {
    const { cart, editToken } = await draft("cobranca-iniciada");
    const created = await order(editToken, cart.id, "LIMITED");
    providerBehaviour = async () => ({ providerPaymentId: `mp_card_${created.id}`, status: "pending" });
    await orderService.createCardPaymentAttempt(created.id, editToken, { token: "t", installments: 1, paymentMethodId: "visa" });
    await change("LIMITED", 2490, 0);
    expect(await order(editToken, cart.id, "LIMITED", 2490)).toMatchObject({ id: created.id, amount: CONFIG_LIMITED });
  });

  // --- 6. Regra pura × fragmento SQL --------------------------------------------

  it("pendingChargeState e repriceableWhere decidem igual em todos os estados", async () => {
    const now = new Date();
    const states: Array<[string, Record<string, unknown>]> = [
      ["sem tentativa", {}],
      ["mock", { provider: "mock", paymentMethod: "MOCK", providerPaymentId: `mock_${RUN_ID}` }],
      ["pix vivo", { paymentMethod: "PIX", providerPaymentId: "x1", pixQrCode: "q", pixExpiresAt: new Date(now.getTime() + 30 * MIN) }],
      ["pix vencido há pouco", { paymentMethod: "PIX", providerPaymentId: "x2", pixQrCode: "q", pixExpiresAt: new Date(now.getTime() - 2 * MIN) }],
      ["pix vencido há muito", { paymentMethod: "PIX", providerPaymentId: "x3", pixQrCode: "q", pixExpiresAt: new Date(now.getTime() - 60 * MIN) }],
      ["pix sem validade", { paymentMethod: "PIX", providerPaymentId: "x4", pixQrCode: "q", pixExpiresAt: null }],
      ["pix em criação", { pixClaimedAt: now, pixIdempotencyKey: "k1" }],
      ["pix ambíguo", { pixIdempotencyKey: "k2" }],
      ["cartão em voo", { cardClaimedAt: now, cardIdempotencyKey: "k3" }],
      ["cartão ambíguo", { cardIdempotencyKey: "k4" }],
      ["cartão aguardando webhook", { paymentMethod: "CARD", providerPaymentId: "x5" }],
      ["real com método MOCK", { providerPaymentId: "x6" }],
      ["falhou", { status: "FAILED" }],
    ];
    const { cart } = await draft("equivalencia");
    for (const [label, data] of states) {
      const row = await prisma.order.create({
        data: {
          cartId: cart.id,
          customerName: "x",
          customerEmail: "x@example.com",
          planType: "LIMITED",
          amount: CONFIG_LIMITED,
          provider: "mercadopago",
          ...data,
          ...(typeof data.providerPaymentId === "string"
            ? { providerPaymentId: `${data.providerPaymentId}_${RUN_ID}_${label.replace(/\s/g, "")}` }
            : {}),
        },
      });
      const pure = orderService.pendingChargeState(row, now) === "none";
      const sql = (await prisma.order.count({ where: { id: row.id, ...orderService.repriceableWhere(now) } })) === 1;
      expect([label, sql]).toEqual([label, pure]);
    }
  });
});
