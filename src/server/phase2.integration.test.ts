/**
 * Testes de INTEGRAÇÃO com banco real (Fase 2).
 *
 * Ficam desligados por padrão — só rodam com opt-in explícito, para nunca
 * atingir um banco por acidente (muito menos um de produção):
 *
 *   RUN_DB_TESTS=true npm test
 *
 * Use um banco de TESTE (ex.: um branch/projeto separado no Neon/Supabase),
 * nunca o banco de desenvolvimento ou produção. Os dados criados aqui são
 * removidos ao final de cada bloco.
 */
import { describe, it, expect, vi, beforeAll, afterEach, afterAll } from "vitest";

const RUN = process.env.RUN_DB_TESTS === "true" && !!process.env.DATABASE_URL;

// Banco remoto (ex.: Supabase) tem latência de rede por query; cada teste faz
// vários round-trips. Timeout generoso para não falhar por latência (não bug).
const DB_TIMEOUT = 60_000;

/**
 * `mockConfirmOrder` é fail-closed: exige PAYMENT_MODE=mock **e**
 * ALLOW_MOCK_PAYMENT_CONFIRMATION=true (ver `src/server/payment/index.ts`).
 *
 * O `.env.local` do desenvolvedor é carregado pelo vitest.config e pode estar
 * em PAYMENT_MODE=real (sandbox do Mercado Pago). Herdar esse valor faria o
 * resultado do teste depender da máquina em que ele roda, então cada teste que
 * exercita o fluxo mock declara o ambiente de que precisa. O `afterEach` abaixo
 * desfaz os stubs, e o guard de produção continua exatamente como está.
 */
function useMockPaymentConfirmation(): void {
  vi.stubEnv("PAYMENT_MODE", "mock");
  vi.stubEnv("ALLOW_MOCK_PAYMENT_CONFIRMATION", "true");
}

describe.skipIf(!RUN)("Fase 2 — integração com banco real", { timeout: DB_TIMEOUT }, () => {
  let prisma: typeof import("@/lib/db").prisma;
  let cartService: typeof import("@/server/cartService");
  let orderService: typeof import("@/server/orderService");
  let getStorage: typeof import("@/server/storage").getStorage;

  const cartIdsToClean: string[] = [];

  beforeAll(async () => {
    ({ prisma } = await import("@/lib/db"));
    cartService = await import("@/server/cartService");
    orderService = await import("@/server/orderService");
    ({ getStorage } = await import("@/server/storage"));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    for (const cartId of cartIdsToClean) {
      const media = await prisma.cartMedia.findMany({ where: { cartId } });
      for (const m of media) {
        await getStorage()
          .delete(m.storageKey)
          .catch(() => {});
      }
      await prisma.order.deleteMany({ where: { cartId } });
      await prisma.cart.deleteMany({ where: { id: cartId } });
    }
    await prisma.$disconnect();
  }, DB_TIMEOUT);

  function jpegBytes(): Buffer {
    return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
  }

  it("cria rascunho, atualiza com token válido e rejeita token inválido", async () => {
    const { cart, editToken } = await cartService.createDraft();
    cartIdsToClean.push(cart.id);
    expect(cart.status).toBe("DRAFT");

    const updated = await cartService.updateDraft(cart.id, editToken, { title: "Para você" });
    expect(updated.title).toBe("Para você");

    await expect(
      cartService.updateDraft(cart.id, "token-invalido", { title: "Hack" }),
    ).rejects.toMatchObject({ code: "unauthorized" });

    await expect(cartService.updateDraft(cart.id, null, { title: "X" })).rejects.toMatchObject({
      code: "unauthorized",
    });
  });

  it("respeita o máximo de fotos e persiste a reordenação/capa", async () => {
    const { cart, editToken } = await cartService.createDraft();
    cartIdsToClean.push(cart.id);

    let current = cart;
    for (let i = 0; i < 6; i++) {
      current = await cartService.addMedia(cart.id, editToken, {
        body: jpegBytes(),
        declaredType: "image/jpeg",
      });
    }
    expect(current.media).toHaveLength(6);

    await expect(
      cartService.addMedia(cart.id, editToken, { body: jpegBytes(), declaredType: "image/jpeg" }),
    ).rejects.toMatchObject({ code: "limit_reached" });

    const ids = current.media.map((m) => m.id);
    const reordered = [ids[2], ids[0], ids[1], ids[3], ids[4], ids[5]];
    const afterReorder = await cartService.reorderMedia(cart.id, editToken, reordered);
    expect(afterReorder.media.map((m) => m.id)).toEqual(reordered);
    expect(afterReorder.media.map((m) => m.position)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("reenvio com o mesmo uploadId não duplica a foto (retry após resposta perdida)", async () => {
    const { cart, editToken } = await cartService.createDraft();
    cartIdsToClean.push(cart.id);
    const uploadId = "0b6f2c1e-8a4d-4c3b-9e2f-1a2b3c4d5e6f";

    const first = await cartService.addMedia(cart.id, editToken, {
      body: jpegBytes(),
      declaredType: "image/jpeg",
      uploadId,
    });
    const retry = await cartService.addMedia(cart.id, editToken, {
      body: jpegBytes(),
      declaredType: "image/jpeg",
      uploadId,
    });
    expect(retry.media.map((m) => m.id)).toEqual(first.media.map((m) => m.id));
    expect(retry.media).toHaveLength(1);
    expect(retry.media[0].storageKey).toMatch(new RegExp(`^carts/${cart.id}/${uploadId}_`));
  });

  it("persiste o ajuste de enquadramento e o preserva ao reordenar/trocar a capa", async () => {
    const { cart, editToken } = await cartService.createDraft();
    cartIdsToClean.push(cart.id);

    let current = cart;
    for (let i = 0; i < 3; i++) {
      current = await cartService.addMedia(cart.id, editToken, {
        body: jpegBytes(),
        declaredType: "image/jpeg",
      });
    }
    const [a, b, c] = current.media.map((m) => m.id);

    // Foto recém-enviada nasce sem metadados — igual às fotos antigas.
    expect(current.media.every((m) => m.framing === null)).toBe(true);

    const adjusted = await cartService.updateMediaFraming(cart.id, editToken, b, {
      x: 0.42,
      y: 0.08,
      zoom: 1.9,
    });
    expect(adjusted.media.find((m) => m.id === b)?.framing).toEqual({
      x: 0.42,
      y: 0.08,
      zoom: 1.9,
    });

    // Relido do banco (é isso que o retomar do rascunho e a carta pública fazem).
    const reloaded = await cartService.getCartForEdit(cart.id, editToken);
    expect(reloaded.media.find((m) => m.id === b)?.framing).toEqual({
      x: 0.42,
      y: 0.08,
      zoom: 1.9,
    });

    // "b" vira capa: o ajuste acompanha a FOTO, não a posição.
    const afterCover = await cartService.reorderMedia(cart.id, editToken, [b, a, c]);
    expect(afterCover.media[0].id).toBe(b);
    expect(afterCover.media[0].framing).toEqual({ x: 0.42, y: 0.08, zoom: 1.9 });
    expect(afterCover.media[1].framing).toBeNull();

    // Restaurar o padrão apaga os metadados de vez.
    const cleared = await cartService.updateMediaFraming(cart.id, editToken, b, null);
    expect(cleared.media.find((m) => m.id === b)?.framing).toBeNull();

    // Um token válido de OUTRO rascunho não alcança esta foto.
    const outro = await cartService.createDraft();
    cartIdsToClean.push(outro.cart.id);
    await expect(
      cartService.updateMediaFraming(outro.cart.id, outro.editToken, b, {
        x: 0,
        y: 0,
        zoom: 3,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("persiste a música selecionada e permite trocar/remover", async () => {
    const { cart, editToken } = await cartService.createDraft();
    cartIdsToClean.push(cart.id);

    const withMusic = await cartService.updateDraft(cart.id, editToken, {
      music: {
        videoId: "2Vv-BfVoq4g",
        youtubeUrl: "https://www.youtube.com/watch?v=2Vv-BfVoq4g",
        title: "Perfect",
        channelTitle: "Ed Sheeran",
        source: "search",
      },
    });
    expect(withMusic.music?.videoId).toBe("2Vv-BfVoq4g");

    const removed = await cartService.updateDraft(cart.id, editToken, { music: null });
    expect(removed.music).toBeNull();
  });

  it("calcula o preço no servidor (ignora valor adulterado pelo cliente)", async () => {
    const { cart, editToken } = await cartService.createDraft({
      recipientType: "namorada",
      title: "Título",
      message: "Mensagem",
      senderName: "Remetente",
    });
    cartIdsToClean.push(cart.id);

    const { getCurrentPlanPrice } = await import("@/server/pricing/planPrices");
    const realPrice = (await getCurrentPlanPrice("LIMITED")).amountCents;

    const order = await orderService.createOrder(editToken, {
      cartId: cart.id,
      planType: "LIMITED",
      customerName: "Ana Teste",
      customerEmail: "ana.teste@example.com",
      acceptTerms: true,
      // @ts-expect-error simula payload malicioso tentando forçar outro valor
      amount: 1,
    });

    expect(order.amount).toBe(realPrice);
    expect(order.amount).not.toBe(1);
  });

  it("fluxo completo: pedido -> confirmação mock idempotente -> publicação -> consulta pública -> e-mail único", async () => {
    useMockPaymentConfirmation();

    const { cart, editToken } = await cartService.createDraft({
      recipientType: "amigo",
      title: "Fluxo completo",
      message: "Mensagem de teste de integração",
      senderName: "Testador",
    });
    cartIdsToClean.push(cart.id);

    const order = await orderService.createOrder(editToken, {
      cartId: cart.id,
      planType: "PERMANENT",
      customerName: "Comprador Teste",
      customerEmail: "comprador.teste@example.com",
      acceptTerms: true,
    });
    expect(order.status).toBe("PENDING");

    const first = await orderService.mockConfirmOrder(order.id, "success");
    expect(first.order.status).toBe("PAID");
    expect(first.cart?.status).toBe("PUBLISHED");
    expect(first.cart?.slug).toBeTruthy();
    expect(first.publicUrl).toContain(first.cart!.slug);

    // Idempotência: confirmar de novo não duplica nem muda o slug.
    const second = await orderService.mockConfirmOrder(order.id, "success");
    expect(second.cart?.slug).toBe(first.cart?.slug);
    expect(second.order.paidAt).toBe(first.order.paidAt);

    // Consulta pública por slug.
    const publicResult = await cartService.getPublicCart(first.cart!.slug!);
    expect(publicResult.state).toBe("ok");

    // Plano PERMANENT não expira.
    expect(first.cart?.expiresAt).toBeNull();

    // E-mail (outbox) criado exatamente uma vez, mesmo com confirmação repetida.
    const deliveries = await prisma.emailDelivery.findMany({ where: { orderId: order.id } });
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].status).toBe("SENT");
  });

  it("carta expirada não é retornada pela rota pública", async () => {
    useMockPaymentConfirmation();

    const { cart, editToken } = await cartService.createDraft({
      recipientType: "mae",
      title: "Expira",
      message: "Vai expirar",
      senderName: "Testador",
    });
    cartIdsToClean.push(cart.id);

    const order = await orderService.createOrder(editToken, {
      cartId: cart.id,
      planType: "LIMITED",
      customerName: "Comprador",
      customerEmail: "comprador2.teste@example.com",
      acceptTerms: true,
    });
    const result = await orderService.mockConfirmOrder(order.id, "success");
    const slug = result.cart!.slug!;

    // Força a expiração diretamente no banco (simula o tempo passando).
    await prisma.cart.update({ where: { id: cart.id }, data: { expiresAt: new Date(Date.now() - 1000) } });

    const publicResult = await cartService.getPublicCart(slug);
    expect(publicResult.state).toBe("expired");
  });

  it("confirmação mock de falha/expiração não publica a carta", async () => {
    useMockPaymentConfirmation();

    const { cart, editToken } = await cartService.createDraft({
      recipientType: "pai",
      title: "Falha",
      message: "Vai falhar",
      senderName: "Testador",
    });
    cartIdsToClean.push(cart.id);

    const order = await orderService.createOrder(editToken, {
      cartId: cart.id,
      planType: "LIMITED",
      customerName: "Comprador",
      customerEmail: "comprador3.teste@example.com",
      acceptTerms: true,
    });
    const failed = await orderService.mockConfirmOrder(order.id, "fail");
    expect(failed.order.status).toBe("FAILED");
    expect(failed.cart).toBeNull();

    const stillDraft = await prisma.cart.findUnique({ where: { id: cart.id } });
    expect(stillDraft?.status).not.toBe("PUBLISHED");
  });
});
