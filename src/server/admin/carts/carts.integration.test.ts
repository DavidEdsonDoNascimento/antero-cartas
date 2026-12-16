/**
 * Testes de INTEGRAÇÃO da gestão de cartinhas do painel (banco real).
 *
 *   pnpm test:integration:pg17      (PostgreSQL 17 descartável)
 *
 * Outros arquivos rodam em paralelo no mesmo banco, então cada consulta da
 * listagem é restrita por um marcador aleatório (`M`) presente no título de
 * todas as cartinhas deste arquivo. Dados fictícios; tudo é apagado ao final.
 * Nunca aponte para um banco real.
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { CartListQuery } from "@/server/admin/carts/query";

const RUN = process.env.RUN_DB_TESTS === "true" && !!process.env.DATABASE_URL;
const DB_TIMEOUT = 60_000;

const M = `zq${randomUUID().replace(/-/g, "").slice(0, 10)}`;
const PAGE_M = `zp${randomUUID().replace(/-/g, "").slice(0, 10)}`;
const NOW = new Date("2025-07-20T15:00:00Z");
/** Datas no passado: `updatedAt` (gravado pelo banco) é sempre depois delas. */
const day = (d: number, h = 12) => new Date(Date.UTC(2025, 6, d, h, 0, 0));
const FUTURE = new Date("2099-01-01T00:00:00Z");

const SECRET_CPF = "123.456.789-09";
const SECRET_PHONE = "+55 11 90000-0000";
const SECRET_QR = `00020126-qr-${randomUUID()}`;
const SECRET_IDEMPOTENCY = `idem-${randomUUID()}`;
const SECRET_FINGERPRINT = "f".repeat(64);
const SECRET_TOKEN_HASH = `${"a".repeat(32)}${randomUUID().replace(/-/g, "")}`;

describe.skipIf(!RUN)("painel — gestão de cartinhas (integração)", { timeout: DB_TIMEOUT }, () => {
  let prisma: typeof import("@/lib/db").prisma;
  let list: typeof import("@/server/admin/carts/list");
  let detailMod: typeof import("@/server/admin/carts/detail");
  let history: typeof import("@/server/admin/carts/history");
  let cartService: typeof import("@/server/cartService");
  const cartIds: string[] = [];
  const ids: Record<string, string> = {};
  const slugs: Record<string, string> = {};
  const publicIds: Record<string, string> = {};
  const orderIds: Record<string, string> = {};

  type OrderSeed = {
    key?: string;
    status: "PENDING" | "PAID" | "FAILED" | "REFUNDED" | "EXPIRED" | "CANCELLED" | "CHARGED_BACK";
    paidAt?: Date | null;
    createdAt: Date;
    providerPaymentId?: string;
    customerName?: string;
    customerEmail?: string;
    events?: { rawStatus: string; createdAt: Date }[];
    secrets?: boolean;
    provider?: string;
  };

  async function seed(
    key: string,
    opts: {
      title?: string;
      status: "DRAFT" | "AWAITING_PAYMENT" | "PUBLISHED";
      createdAt: Date;
      expiresAt?: Date | null;
      publishedAt?: Date | null;
      orders?: OrderSeed[];
      photos?: number;
      music?: boolean;
      recipientName?: string;
    },
  ) {
    const published = opts.status === "PUBLISHED";
    const slug = published ? `s${randomUUID().replace(/-/g, "")}` : null;
    const publicId = published ? `p${randomUUID().replace(/-/g, "")}` : null;
    const cart = await prisma.cart.create({
      data: {
        editTokenHash: key === "published" ? SECRET_TOKEN_HASH : "x".repeat(64),
        title: opts.title ?? `${M} ${key}`,
        message: `Mensagem fictícia de ${key}`,
        recipientType: "outro",
        recipientName: opts.recipientName ?? "Pessoa Fictícia",
        senderName: "Remetente Fictício",
        status: opts.status,
        createdAt: opts.createdAt,
        slug,
        publicId,
        planType: published ? "LIMITED" : null,
        publishedAt: opts.publishedAt ?? null,
        expiresAt: opts.expiresAt ?? null,
        presentation: "papel-luz",
        ...(opts.music
          ? {
              musicVideoId: "dQw4w9WgXcQ",
              musicUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
              musicTitle: "Música Fictícia",
              musicChannelTitle: "Canal Fictício",
              musicSource: "SEARCH" as const,
            }
          : {}),
      },
    });
    cartIds.push(cart.id);
    ids[key] = cart.id;
    if (slug) slugs[key] = slug;
    if (publicId) publicIds[key] = publicId;

    for (let i = 0; i < (opts.photos ?? 0); i++) {
      const name = randomUUID();
      await prisma.cartMedia.create({
        data: {
          cartId: cart.id,
          url: `/api/media/carts/${cart.id}/${name}.jpg`,
          storageKey: `carts/${cart.id}/${name}.jpg`,
          mimeType: "image/jpeg",
          sizeBytes: 1000 + i,
          position: i,
          createdAt: new Date(opts.createdAt.getTime() + (i + 1) * 60_000),
          ...(i === 0 ? { focalX: 0.3, focalY: 0.6, zoom: 1.5 } : {}),
        },
      });
    }

    for (const o of opts.orders ?? []) {
      const order = await prisma.order.create({
        data: {
          cartId: cart.id,
          customerName: o.customerName ?? `Cliente Fictício ${M}`,
          customerEmail: o.customerEmail ?? `${M}@exemplo.test`,
          customerDocument: o.secrets ? SECRET_CPF : null,
          customerPhone: o.secrets ? SECRET_PHONE : null,
          planType: "LIMITED",
          amount: 1890,
          provider: o.provider ?? "mercadopago",
          paymentMethod: (o.provider ?? "mercadopago") === "mock" ? "MOCK" : "PIX",
          status: o.status,
          paidAt: o.paidAt ?? null,
          createdAt: o.createdAt,
          providerPaymentId: o.providerPaymentId ?? null,
          ...(o.secrets
            ? {
                pixQrCode: SECRET_QR,
                pixQrCodeBase64: SECRET_QR,
                pixIdempotencyKey: SECRET_IDEMPOTENCY,
                cardTokenFingerprint: SECRET_FINGERPRINT,
                pixExpiresAt: new Date(o.createdAt.getTime() + 30 * 60_000),
              }
            : {}),
        },
      });
      if (o.key) orderIds[o.key] = order.id;
      for (const ev of o.events ?? []) {
        await prisma.paymentEvent.create({
          data: {
            orderId: order.id,
            provider: "mercadopago",
            providerEventId: `ev-${randomUUID()}`,
            type: "payment",
            providerPaymentId: o.providerPaymentId ?? null,
            rawStatus: ev.rawStatus,
            createdAt: ev.createdAt,
            processedAt: ev.createdAt,
          },
        });
      }
      if (o.secrets) {
        await prisma.emailDelivery.create({
          data: {
            orderId: order.id,
            type: "cart_published",
            recipient: o.customerEmail ?? `${M}@exemplo.test`,
            status: "SENT",
            payload: `corpo do e-mail ${SECRET_QR}`,
            attempts: 1,
            sentAt: o.paidAt ?? o.createdAt,
          },
        });
      }
    }
    return cart;
  }

  const q = (overrides: Partial<CartListQuery> = {}): CartListQuery => ({
    q: M,
    state: "all",
    payment: "all",
    sort: "created_desc",
    page: 1,
    ...overrides,
  });
  const keysOf = async (overrides: Partial<CartListQuery> = {}) =>
    (await list.listAdminCarts(q(overrides), NOW)).items.map((i) => Object.entries(ids).find(([, v]) => v === i.id)?.[0]);

  beforeAll(async () => {
    if (process.env.APP_ENV === "production") throw new Error("integração nunca roda com APP_ENV=production");
    ({ prisma } = await import("@/lib/db"));
    list = await import("@/server/admin/carts/list");
    detailMod = await import("@/server/admin/carts/detail");
    history = await import("@/server/admin/carts/history");
    cartService = await import("@/server/cartService");

    await seed("draft", { status: "DRAFT", createdAt: day(1) });
    await seed("awaiting", {
      status: "AWAITING_PAYMENT",
      createdAt: day(2),
      orders: [{ key: "awaiting", status: "PENDING", createdAt: day(2, 13), providerPaymentId: `mp-${M}-1`, secrets: true }],
    });
    await seed("published", {
      status: "PUBLISHED",
      createdAt: day(3),
      publishedAt: day(3, 14),
      expiresAt: FUTURE,
      photos: 2,
      music: true,
      recipientName: `Destinatária ${M}`,
      orders: [
        {
          key: "published",
          status: "PAID",
          createdAt: day(3, 13),
          paidAt: day(3, 14),
          providerPaymentId: `mp-${M}-2`,
          customerName: "Comprador Exemplo",
          customerEmail: `Comprador.${M}@Exemplo.test`,
          events: [{ rawStatus: "approved", createdAt: day(3, 14) }],
          secrets: true,
        },
      ],
    });
    await seed("expired", {
      status: "PUBLISHED",
      createdAt: day(4),
      publishedAt: day(4, 14),
      expiresAt: day(8),
      orders: [{ status: "PAID", createdAt: day(4, 13), paidAt: day(4, 14) }],
    });
    await seed("suspended", {
      status: "PUBLISHED",
      createdAt: day(5),
      publishedAt: day(5, 14),
      expiresAt: FUTURE,
      orders: [
        {
          status: "REFUNDED",
          createdAt: day(5, 13),
          paidAt: day(5, 14),
          events: [
            { rawStatus: "approved", createdAt: day(5, 14) },
            { rawStatus: "refunded", createdAt: day(6, 9) },
          ],
        },
      ],
    });
    await seed("multi", {
      status: "PUBLISHED",
      createdAt: day(6),
      publishedAt: day(6, 16),
      expiresAt: FUTURE,
      orders: [
        { status: "FAILED", createdAt: day(6, 13) },
        { key: "multi-paid", status: "PAID", createdAt: day(6, 15), paidAt: day(6, 16) },
        { status: "REFUNDED", createdAt: day(6, 17), paidAt: day(6, 18) },
      ],
    });
    await seed("unpaid", {
      status: "AWAITING_PAYMENT",
      createdAt: day(7),
      orders: [{ status: "EXPIRED", createdAt: day(7, 13) }],
    });

    for (let i = 0; i < 23; i++) {
      const cart = await prisma.cart.create({
        data: {
          editTokenHash: "x".repeat(64),
          title: `${PAGE_M} ${String(i).padStart(2, "0")}`,
          createdAt: new Date(day(10).getTime() + i * 60_000),
        },
      });
      cartIds.push(cart.id);
    }
  });

  afterAll(async () => {
    if (!prisma) return;
    const orders = await prisma.order.findMany({ where: { cartId: { in: cartIds } }, select: { id: true } });
    const oids = orders.map((o) => o.id);
    await prisma.paymentEvent.deleteMany({ where: { orderId: { in: oids } } });
    await prisma.emailDelivery.deleteMany({ where: { orderId: { in: oids } } });
    await prisma.order.deleteMany({ where: { id: { in: oids } } });
    await prisma.cartMedia.deleteMany({ where: { cartId: { in: cartIds } } });
    await prisma.cart.deleteMany({ where: { id: { in: cartIds } } });
  });

  describe("listagem", () => {
    it("lista todos os estados (rascunho, aguardando, publicadas), mais recentes primeiro", async () => {
      expect(await keysOf()).toEqual(["unpaid", "multi", "suspended", "expired", "published", "awaiting", "draft"]);
      expect(await keysOf({ sort: "created_asc" })).toEqual([
        "draft",
        "awaiting",
        "published",
        "expired",
        "suspended",
        "multi",
        "unpaid",
      ]);
    });

    it("sem nenhuma cartinha encontrada: lista vazia e uma página", async () => {
      const r = await list.listAdminCarts(q({ q: `${M}-nada-${randomUUID()}` }), NOW);
      expect(r).toMatchObject({ items: [], total: 0, page: 1, pageCount: 1 });
    });

    it("rascunho sem pedido: sem comprador, pagamento 'Sem pedido'", async () => {
      const [item] = (await list.listAdminCarts(q({ state: "draft" }), NOW)).items;
      expect(item.id).toBe(ids.draft);
      expect(item.buyer).toBeNull();
      expect(item.payment).toMatchObject({ state: "none", orderCount: 0 });
      expect(item.situation).toBe("draft");
    });

    it("cartinhas publicadas: fotos, música, plano e comprador; expiração e estorno calculados", async () => {
      const items = (await list.listAdminCarts(q(), NOW)).items;
      const byKey = (k: string) => items.find((i) => i.id === ids[k])!;
      expect(byKey("published")).toMatchObject({
        situation: "published",
        planType: "LIMITED",
        photoCount: 2,
        hasMusic: true,
        buyer: { name: "Comprador Exemplo" },
        payment: { state: "paid", orderCount: 1 },
      });
      expect(byKey("expired").situation).toBe("published_expired");
      expect(byKey("suspended")).toMatchObject({ situation: "published_suspended", payment: { state: "refunded" } });
      expect(byKey("awaiting")).toMatchObject({ situation: "awaiting_payment", payment: { state: "pending" } });
      expect(byKey("draft")).toMatchObject({ photoCount: 0, hasMusic: false });
    });

    it("vários pedidos na mesma cartinha: conta todos e o pago define comprador e situação", async () => {
      const [item] = (await list.listAdminCarts(q({ q: ids.multi }), NOW)).items;
      expect(item.payment).toMatchObject({ state: "paid", orderCount: 3, paidCount: 1 });
      expect(item.situation).toBe("published");
    });

    it("filtros de situação (status gravado × expiração calculada)", async () => {
      expect(await keysOf({ state: "draft" })).toEqual(["draft"]);
      expect(await keysOf({ state: "awaiting_payment" })).toEqual(["unpaid", "awaiting"]);
      expect(await keysOf({ state: "published" })).toEqual(["multi", "suspended", "published"]);
      expect(await keysOf({ state: "expired" })).toEqual(["expired"]);
      expect(await keysOf({ state: "suspended" })).toEqual(["suspended"]);
    });

    it("filtros de pagamento seguem a mesma regra do resumo", async () => {
      expect(await keysOf({ payment: "none" })).toEqual(["draft"]);
      expect(await keysOf({ payment: "pending" })).toEqual(["awaiting"]);
      expect(await keysOf({ payment: "paid" })).toEqual(["multi", "expired", "published"]);
      expect(await keysOf({ payment: "reversed" })).toEqual(["suspended"]);
      expect(await keysOf({ payment: "unpaid" })).toEqual(["unpaid"]);
      // Cada item filtrado tem o resumo correspondente.
      for (const [payment, state] of [
        ["none", "none"],
        ["pending", "pending"],
        ["paid", "paid"],
        ["unpaid", "unpaid"],
      ] as const) {
        for (const item of (await list.listAdminCarts(q({ payment }), NOW)).items) {
          expect(item.payment.state).toBe(state);
        }
      }
    });

    it("busca por título (trecho, sem diferenciar maiúsculas)", async () => {
      expect(await keysOf({ q: `${M} PUBLISHED`.toUpperCase() })).toEqual(["published"]);
    });

    it("busca por cliente: nome e e-mail do comprador, destinatário", async () => {
      const r1 = await list.listAdminCarts(q({ q: "comprador exemplo" }), NOW);
      expect(r1.items.map((i) => i.id)).toContain(ids.published);
      expect(await keysOf({ q: `comprador.${M}@exemplo.TEST` })).toEqual(["published"]);
      expect(await keysOf({ q: `Destinatária ${M}` })).toEqual(["published"]);
    });

    it("busca por identificador: id da cartinha, slug, publicId, id do pedido, id no Mercado Pago", async () => {
      expect(await keysOf({ q: ids.draft })).toEqual(["draft"]);
      expect(await keysOf({ q: slugs.published })).toEqual(["published"]);
      expect(await keysOf({ q: publicIds.published })).toEqual(["published"]);
      expect(await keysOf({ q: orderIds.awaiting })).toEqual(["awaiting"]);
      expect(await keysOf({ q: `mp-${M}-2` })).toEqual(["published"]);
    });

    it("busca por URL colada: /c/, /presente/, /pedido/, /checkout/", async () => {
      expect(await keysOf({ q: `https://cartas.exemplo.test/c/${slugs.published}` })).toEqual(["published"]);
      expect(await keysOf({ q: `cartas.exemplo.test/presente/${publicIds.suspended}` })).toEqual(["suspended"]);
      expect(await keysOf({ q: `https://cartas.exemplo.test/pedido/${orderIds["multi-paid"]}/sucesso` })).toEqual(["multi"]);
      expect(await keysOf({ q: `/checkout/${ids.awaiting}?x=1` })).toEqual(["awaiting"]);
    });

    it("paginação no servidor: 20 por página, sem repetir nem pular", async () => {
      const p1 = await list.listAdminCarts(q({ q: PAGE_M }), NOW);
      const p2 = await list.listAdminCarts(q({ q: PAGE_M, page: 2 }), NOW);
      expect(p1).toMatchObject({ total: 23, pageCount: 2, page: 1, pageSize: 20 });
      expect(p1.items).toHaveLength(20);
      expect(p2.items).toHaveLength(3);
      const titles = [...p1.items, ...p2.items].map((i) => i.title);
      expect(new Set(titles).size).toBe(23);
      expect(titles[0]).toBe(`${PAGE_M} 22`);
      expect(titles[22]).toBe(`${PAGE_M} 00`);
      // Página além do fim: mostra a última.
      expect((await list.listAdminCarts(q({ q: PAGE_M, page: 99 }), NOW)).page).toBe(2);
    });

    it("a listagem não carrega a mensagem nem dados sensíveis", async () => {
      const r = await list.listAdminCarts(q(), NOW);
      const json = JSON.stringify(r);
      expect(json).not.toContain("Mensagem fictícia");
      for (const secret of [SECRET_CPF, SECRET_PHONE, SECRET_QR, SECRET_IDEMPOTENCY, SECRET_TOKEN_HASH]) {
        expect(json).not.toContain(secret);
      }
    });
  });

  describe("detalhes e histórico", () => {
    it("id inexistente ou malformado: null", async () => {
      expect(await detailMod.loadAdminCartDetail(`nao-existe-${M}`, NOW)).toBeNull();
      expect(await detailMod.loadAdminCartDetail("../etc/passwd", NOW)).toBeNull();
      expect(await detailMod.loadAdminCartDetail("", NOW)).toBeNull();
    });

    it("publicada: conteúdo, fotos na ordem, música, pedidos e links", async () => {
      const d = (await detailMod.loadAdminCartDetail(ids.published, NOW))!;
      expect(d.cart.message).toBe("Mensagem fictícia de published");
      expect(d.media.map((m) => m.position)).toEqual([0, 1]);
      expect(d.media[0].framing).toEqual({ x: 0.3, y: 0.6, zoom: 1.5 });
      expect(d.cart.music).toMatchObject({ videoId: "dQw4w9WgXcQ", title: "Música Fictícia" });
      expect(d.orders).toHaveLength(1);
      expect(d.orders[0]).toMatchObject({ status: "PAID", providerPaymentId: `mp-${M}-2`, amountCents: 1890 });
      expect(d.orders[0].emails).toEqual([expect.objectContaining({ type: "cart_published", status: "SENT" })]);
      expect(d.publicAccess).toBe("active");
      expect(d.publicUrl).toMatch(new RegExp(`/c/${slugs.published}$`));
      expect(d.giftUrl).toMatch(new RegExp(`/presente/${publicIds.published}$`));
    });

    it("vários pedidos: todos aparecem, em ordem de criação", async () => {
      const d = (await detailMod.loadAdminCartDetail(ids.multi, NOW))!;
      expect(d.orders.map((o) => o.status)).toEqual(["FAILED", "PAID", "REFUNDED"]);
      expect(d.payment).toMatchObject({ state: "paid", paidCount: 1, orderCount: 3 });
    });

    it("não expõe token de edição, CPF, telefone, Pix, chaves de idempotência nem corpo de e-mail", async () => {
      for (const key of ["published", "awaiting"]) {
        const d = await detailMod.loadAdminCartDetail(ids[key], NOW);
        const json = JSON.stringify(d);
        for (const secret of [SECRET_CPF, SECRET_PHONE, SECRET_QR, SECRET_IDEMPOTENCY, SECRET_FINGERPRINT, SECRET_TOKEN_HASH]) {
          expect(json).not.toContain(secret);
        }
        expect(json).not.toMatch(/editTokenHash|customerDocument|customerPhone|pixQrCode|IdempotencyKey|cardTokenFingerprint|"storageKey":"|payload/);
      }
    });

    it("a prévia do painel não cria acesso público: o estado coincide com a rota /c/", async () => {
      // Aguardando pagamento: sem slug, sem URL, e nenhuma rota pública a encontra.
      const awaiting = (await detailMod.loadAdminCartDetail(ids.awaiting, NOW))!;
      expect(awaiting).toMatchObject({ publicAccess: "not_published", publicUrl: null, giftUrl: null });
      expect(detailMod.previewCartFrom(awaiting.cart)).toMatchObject({ id: "", slug: null, publicId: null });

      // A regra do painel é a mesma de getPublicCart (que o painel não altera).
      expect((await cartService.getPublicCart(slugs.published)).state).toBe("ok");
      expect((await cartService.getPublicCart(slugs.expired)).state).toBe("expired");
      expect((await cartService.getPublicCart(slugs.suspended)).state).toBe("not_found");
      expect((await detailMod.loadAdminCartDetail(ids.expired, NOW))!.publicAccess).toBe("expired");
      expect((await detailMod.loadAdminCartDetail(ids.suspended, NOW))!.publicAccess).toBe("suspended");

      // Ler os detalhes não escreve nada na cartinha.
      const before = await prisma.cart.findUniqueOrThrow({ where: { id: ids.awaiting } });
      await detailMod.loadAdminCartDetail(ids.awaiting, NOW);
      const after = await prisma.cart.findUniqueOrThrow({ where: { id: ids.awaiting } });
      expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
      expect(after.status).toBe("AWAITING_PAYMENT");
    });

    it("histórico do rascunho: só criação e última escrita, nada inventado", async () => {
      const d = (await detailMod.loadAdminCartDetail(ids.draft, NOW))!;
      const events = history.buildCartHistory(d, NOW);
      expect(events.map((e) => e.source)).toEqual(["Cart.createdAt", "Cart.updatedAt"]);
      expect(events.every((e) => e.certainty === "confirmed")).toBe(true);
    });

    it("histórico da publicada: pedido, notificação, aprovação, publicação, e-mail e fotos atuais", async () => {
      const d = (await detailMod.loadAdminCartDetail(ids.published, NOW))!;
      const events = history.buildCartHistory(d, NOW);
      const titles = events.map((e) => e.title);
      expect(titles).toEqual(
        expect.arrayContaining([
          "Cartinha criada (rascunho)",
          "Foto enviada — hoje na posição 1",
          "Foto enviada — hoje na posição 2",
          "Entrou em pagamento",
          expect.stringMatching(/^Pedido criado/),
          expect.stringMatching(/^Cobrança Pix gerada/),
          expect.stringMatching(/^Notificação do Mercado Pago/),
          expect.stringMatching(/^Pagamento aprovado/),
          "Cartinha publicada",
          expect.stringMatching(/^E-mail “cartinha publicada” enviado/),
          "Prazo de exibição termina",
        ]),
      );
      expect(events.find((e) => e.title === "Entrou em pagamento")!.certainty).toBe("inferred");
      expect(events.find((e) => e.title.startsWith("Cobrança Pix"))).toMatchObject({ at: null, certainty: "inferred" });
      expect(events.find((e) => e.title === "Prazo de exibição termina")!.certainty).toBe("scheduled");
      // Ordem cronológica.
      const order = events.map((e) => e.sortAt.getTime());
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    });

    it("estorno: horário confirmado pela notificação do Mercado Pago quando existe", async () => {
      const d = (await detailMod.loadAdminCartDetail(ids.suspended, NOW))!;
      const reversal = history.buildCartHistory(d, NOW).find((e) => e.title.startsWith("Pagamento reembolsado"))!;
      expect(reversal).toMatchObject({ certainty: "confirmed", source: "PaymentEvent.createdAt" });
      expect(reversal.at!.toISOString()).toBe(day(6, 9).toISOString());

      // Sem notificação (pedido revertido do cartão "multi"): inferido, sem horário.
      const multi = (await detailMod.loadAdminCartDetail(ids.multi, NOW))!;
      const inferred = history.buildCartHistory(multi, NOW).find((e) => e.title.startsWith("Pedido reembolsado"))!;
      expect(inferred).toMatchObject({ at: null, certainty: "inferred" });
    });

    it("eventos administrativos registrados para a cartinha aparecem no histórico", async () => {
      const log = await prisma.adminAuditLog.create({
        data: { action: "cart_text_updated", targetType: "cart", targetId: ids.unpaid, sessionId: "sessao-ficticia-123456" },
      });
      try {
        const d = (await detailMod.loadAdminCartDetail(ids.unpaid, NOW))!;
        expect(d.audit).toEqual([expect.objectContaining({ action: "cart_text_updated", sessionRef: "123456" })]);
        expect(history.buildCartHistory(d, NOW).some((e) => e.source === "AdminAuditLog")).toBe(true);
      } finally {
        await prisma.adminAuditLog.delete({ where: { id: log.id } });
      }
    });
  });
});
