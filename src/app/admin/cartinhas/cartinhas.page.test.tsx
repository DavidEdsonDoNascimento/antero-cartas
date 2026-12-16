/**
 * Páginas `/admin/cartinhas` e `/admin/cartinhas/[id]` (sem banco): a sessão é
 * conferida antes de qualquer leitura, a listagem mostra o que recebe (inclusive
 * vazia) e os detalhes mostram fotos, música, pedidos, prévia e histórico, sem
 * dados que não devem aparecer.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import type { AdminCartDetail } from "@/server/admin/carts/detail";
import type { AdminCartListResult } from "@/server/admin/carts/list";
import type { Cart } from "@/lib/types";

const { redirectMock, notFoundMock, validateMock, listMock, detailMock } = vi.hoisted(() => ({
  redirectMock: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
  notFoundMock: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  validateMock: vi.fn(),
  listMock: vi.fn(),
  detailMock: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/components/presentation/fonts", () => ({ presentationFontVars: "" }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ name: "antero_admin", value: "y".repeat(43) }) }) }));
vi.mock("next/navigation", () => ({
  redirect: redirectMock,
  notFound: notFoundMock,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/server/admin/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/admin/session")>()),
  validateAdminSession: validateMock,
}));
vi.mock("@/server/admin/carts/list", () => ({ listAdminCarts: listMock }));
vi.mock("@/server/admin/carts/detail", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/admin/carts/detail")>()),
  loadAdminCartDetail: detailMock,
}));

const { hashAdminPassword } = await import("@/server/admin/password");
const { default: CartsPage } = await import("@/app/admin/cartinhas/page");
const { default: CartDetailPage } = await import("@/app/admin/cartinhas/[id]/page");

const SESSION = {
  id: "s1",
  createdAt: new Date("2032-07-20T12:00:00Z"),
  expiresAt: new Date("2099-01-01T00:00:00Z"),
  idleExpiresAt: new Date("2099-01-01T00:00:00Z"),
};
const D = (iso: string) => new Date(iso);
const html = (el: unknown) => renderToStaticMarkup(el as ReactElement).replace(/ /g, " ");

function emptyList(overrides: Partial<AdminCartListResult> = {}): AdminCartListResult {
  return { items: [], total: 0, page: 1, pageCount: 1, pageSize: 20, ...overrides };
}

function domainCart(overrides: Partial<Cart> = {}): Cart {
  return {
    id: "cart_fict_0001",
    slug: "slug-ficticio-123456",
    status: "PUBLISHED",
    recipientType: "outro",
    recipientName: "Pessoa Fictícia",
    occasion: "aniversario",
    title: "Carta de exemplo",
    message: "Mensagem fictícia\ncom duas linhas",
    senderName: "Remetente Fictício",
    signature: "Com carinho",
    theme: "romantico",
    music: {
      videoId: "dQw4w9WgXcQ",
      youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      title: "Música Fictícia",
      channelTitle: "Canal Fictício",
      source: "search",
    },
    relationshipStartDate: null,
    showRelationshipCounter: false,
    planType: "LIMITED",
    presentation: "papel-luz",
    presentationOptions: null,
    publicId: "pub-ficticio-123456",
    sharePreviewVersion: 1,
    media: [
      {
        id: "m1",
        cartId: "cart_fict_0001",
        type: "photo",
        url: "/api/media/carts/cart_fict_0001/foto-1.jpg",
        storageKey: "carts/cart_fict_0001/foto-1.jpg",
        position: 0,
        framing: { x: 0.3, y: 0.6, zoom: 1.5 },
        createdAt: "2032-07-03T12:01:00.000Z",
      },
    ],
    expiresAt: "2032-08-02T14:00:00.000Z",
    publishedAt: "2032-07-03T14:00:00.000Z",
    createdAt: "2032-07-03T12:00:00.000Z",
    updatedAt: "2032-07-03T14:00:00.000Z",
    ...overrides,
  };
}

function detail(overrides: Partial<AdminCartDetail> = {}): AdminCartDetail {
  const cart = domainCart();
  return {
    id: cart.id,
    slug: cart.slug,
    publicId: cart.publicId,
    status: "PUBLISHED",
    situation: "published",
    publicAccess: "active",
    publicUrl: "https://cartas.exemplo.test/c/slug-ficticio-123456",
    giftUrl: "https://cartas.exemplo.test/presente/pub-ficticio-123456",
    createdAt: D("2032-07-03T12:00:00Z"),
    updatedAt: D("2032-07-03T14:00:00Z"),
    publishedAt: D("2032-07-03T14:00:00Z"),
    expiresAt: D("2099-08-02T14:00:00Z"),
    planType: "LIMITED",
    sharePreviewVersion: 1,
    cart,
    media: [
      {
        id: "m1",
        url: "/api/media/carts/cart_fict_0001/foto-1.jpg",
        position: 0,
        mimeType: "image/jpeg",
        sizeBytes: 204800,
        width: 1400,
        height: 1050,
        framing: { x: 0.3, y: 0.6, zoom: 1.5 },
        createdAt: D("2032-07-03T12:01:00Z"),
      },
    ],
    orders: [
      {
        id: "order_fict_0001",
        status: "PAID",
        planType: "LIMITED",
        amountCents: 1890,
        currency: "BRL",
        paymentMethod: "PIX",
        provider: "mercadopago",
        providerPaymentId: "123456789",
        customerName: "Comprador Exemplo",
        customerEmail: "comprador@exemplo.test",
        createdAt: D("2032-07-03T13:00:00Z"),
        updatedAt: D("2032-07-03T14:00:00Z"),
        paidAt: D("2032-07-03T14:00:00Z"),
        pixExpiresAt: D("2032-07-03T13:30:00Z"),
        planPriceVersion: 2,
        paymentEvents: [],
        emails: [],
      },
    ],
    payment: { state: "paid", orderCount: 1, paidCount: 1, onlyTestPayments: false },
    audit: [],
    ...overrides,
  };
}

beforeEach(async () => {
  vi.stubEnv("APP_ENV", "local");
  vi.stubEnv("ADMIN_PASSWORD_HASH", await hashAdminPassword("frase-senha de teste longa", { log2N: 14, r: 8, p: 1 }));
  vi.stubEnv("ADMIN_LOGIN_EMAIL", "admin@exemplo.test");
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("acesso não autorizado", () => {
  it("/admin/cartinhas sem sessão: redireciona antes de ler a busca ou consultar o banco", async () => {
    validateMock.mockResolvedValue(null);
    const searchParams = { then: vi.fn() } as unknown as Promise<Record<string, string>>;
    await expect(CartsPage({ searchParams })).rejects.toThrow("NEXT_REDIRECT:/admin/login");
    expect(listMock).not.toHaveBeenCalled();
    expect((searchParams as unknown as { then: ReturnType<typeof vi.fn> }).then).not.toHaveBeenCalled();
  });

  it("/admin/cartinhas/[id] sem sessão: redireciona antes de ler o id ou consultar o banco", async () => {
    validateMock.mockResolvedValue(null);
    const params = { then: vi.fn() } as unknown as Promise<{ id: string }>;
    await expect(CartDetailPage({ params })).rejects.toThrow("NEXT_REDIRECT:/admin/login");
    expect(detailMock).not.toHaveBeenCalled();
    expect((params as unknown as { then: ReturnType<typeof vi.fn> }).then).not.toHaveBeenCalled();
  });

  it("admin não configurado: redireciona mesmo com cookie", async () => {
    vi.stubEnv("ADMIN_LOGIN_EMAIL", "");
    await expect(CartsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_REDIRECT:/admin/login");
    expect(validateMock).not.toHaveBeenCalled();
    expect(listMock).not.toHaveBeenCalled();
  });
});

describe("/admin/cartinhas", () => {
  beforeEach(() => validateMock.mockResolvedValue(SESSION));

  it("sem nenhuma cartinha", async () => {
    listMock.mockResolvedValue(emptyList());
    const out = html(await CartsPage({ searchParams: Promise.resolve({}) }));
    expect(out).toContain("Nenhuma cartinha criada ainda.");
    expect(out).toContain("0 cartinhas");
  });

  it("filtro sem resultado: mensagem própria; a busca e os filtros chegam normalizados", async () => {
    listMock.mockResolvedValue(emptyList());
    const out = html(
      await CartsPage({ searchParams: Promise.resolve({ q: "  ana  ", situacao: "draft", pagamento: "bogus", pagina: "2" }) }),
    );
    expect(out).toContain("Nenhuma cartinha encontrada com esses filtros.");
    expect(listMock).toHaveBeenCalledWith({ q: "ana", state: "draft", payment: "all", sort: "created_desc", page: 2 });
  });

  it("com cartinhas: título, situação, pagamento, comprador, plano, fotos, música e paginação", async () => {
    listMock.mockResolvedValue(
      emptyList({
        total: 41,
        page: 2,
        pageCount: 3,
        items: [
          {
            id: "cart_fict_0001",
            title: "Carta de exemplo",
            recipientName: "Pessoa Fictícia",
            status: "PUBLISHED",
            situation: "published",
            planType: "PERMANENT",
            createdAt: D("2032-07-03T12:00:00Z"),
            updatedAt: D("2032-07-03T14:00:00Z"),
            publishedAt: D("2032-07-03T14:00:00Z"),
            expiresAt: null,
            buyer: { name: "Comprador Exemplo", email: "comprador@exemplo.test" },
            payment: { state: "paid", orderCount: 2, paidCount: 1, onlyTestPayments: false },
            photoCount: 3,
            hasMusic: true,
          },
          {
            id: "cart_fict_0002",
            title: "",
            recipientName: "",
            status: "DRAFT",
            situation: "draft",
            planType: null,
            createdAt: D("2032-07-04T12:00:00Z"),
            updatedAt: D("2032-07-04T12:00:00Z"),
            publishedAt: null,
            expiresAt: null,
            buyer: null,
            payment: { state: "none", orderCount: 0, paidCount: 0, onlyTestPayments: false },
            photoCount: 1,
            hasMusic: false,
          },
        ],
      }),
    );
    const out = html(await CartsPage({ searchParams: Promise.resolve({ q: "exemplo", pagina: "2" }) }));
    expect(out).toContain('href="/admin/cartinhas/cart_fict_0001"');
    expect(out).toContain("Carta de exemplo");
    expect(out).toContain("Publicada");
    expect(out).toContain("Pago · 2 pedidos");
    expect(out).toContain("Comprador Exemplo");
    expect(out).toContain("comprador@exemplo.test");
    expect(out).toContain("Para Sempre");
    expect(out).toContain("3 fotos");
    expect(out).toContain("Com música");
    expect(out).toContain("Sem título");
    expect(out).toContain("sem comprador");
    expect(out).toContain("Sem música");
    expect(out).toContain("1 foto");
    expect(out).toContain("41 cartinhas · página 2 de 3");
    expect(out).toContain('href="/admin/cartinhas?q=exemplo"');
    expect(out).toContain('href="/admin/cartinhas?q=exemplo&amp;pagina=3"');
  });

  it("navegação do painel: visão geral, cartinhas e planos (sem funções não implementadas)", async () => {
    listMock.mockResolvedValue(emptyList());
    const out = html(await CartsPage({ searchParams: Promise.resolve({}) }));
    const nav = out.slice(out.indexOf('aria-label="Painel administrativo"'), out.indexOf("</nav>"));
    expect([...nav.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/admin", "/admin/cartinhas", "/admin/planos"]);
    expect(out).toMatch(/Sair/);
    expect(out).toMatch(/Encerrar todas/);
  });
});

describe("/admin/cartinhas/[id]", () => {
  beforeEach(() => validateMock.mockResolvedValue(SESSION));

  it("id inexistente: 404", async () => {
    detailMock.mockResolvedValue(null);
    await expect(CartDetailPage({ params: Promise.resolve({ id: "nao-existe" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("mostra conteúdo, fotos, música, plano, pedidos, prévia e histórico", async () => {
    detailMock.mockResolvedValue(detail());
    const out = html(await CartDetailPage({ params: Promise.resolve({ id: "cart_fict_0001" }) }));
    for (const expected of [
      "Carta de exemplo",
      "Pessoa Fictícia",
      "Remetente Fictício",
      "Com carinho",
      "Aniversário",
      "Mensagem fictícia\ncom duas linhas",
      "Estilo Papel e Luz",
      "Música Fictícia",
      "dQw4w9WgXcQ",
      "Fotos (1)",
      "/api/media/carts/cart_fict_0001/foto-1.jpg",
      "zoom 1.50×",
      "Acessível pelo link",
      "https://cartas.exemplo.test/c/slug-ficticio-123456",
      "Comprador Exemplo",
      "order_fict_0001",
      "123456789",
      "(preço v2)",
      "Histórico",
      "Cartinha criada (rascunho)",
      "Pagamento aprovado",
      "O sistema não registra:",
    ]) {
      expect(out).toContain(expected);
    }
    expect(out).toContain('data-testid="admin-cart-preview"');
    expect(out).toContain('data-testid="letter-preview"');
  });

  it("rascunho sem pedido: sem comprador, sem URL pública e com a prévia no painel", async () => {
    const draftCart = domainCart({ status: "DRAFT", slug: null, publicId: null, music: null, media: [], planType: null });
    detailMock.mockResolvedValue(
      detail({
        status: "DRAFT",
        situation: "draft",
        publicAccess: "not_published",
        publicUrl: null,
        giftUrl: null,
        slug: null,
        publicId: null,
        publishedAt: null,
        expiresAt: null,
        planType: null,
        cart: draftCart,
        media: [],
        orders: [],
        payment: { state: "none", orderCount: 0, paidCount: 0, onlyTestPayments: false },
      }),
    );
    const out = html(await CartDetailPage({ params: Promise.resolve({ id: "cart_fict_0001" }) }));
    expect(out).toContain("Rascunho");
    expect(out).toContain("Sem acesso público (não publicada)");
    expect(out).toContain("Nenhum pedido");
    expect(out).toContain("Nenhuma foto vinculada.");
    expect(out).toContain("Sem música");
    expect(out).not.toContain("/c/");
    expect(out).toContain('data-testid="letter-preview"');
  });

  it("carta legada (sem estilo 2.0): prévia com o renderizador antigo", async () => {
    const legacy = domainCart({ presentation: null });
    detailMock.mockResolvedValue(detail({ cart: legacy }));
    const out = html(await CartDetailPage({ params: Promise.resolve({ id: "cart_fict_0001" }) }));
    expect(out).toContain("Carta anterior à 2.0");
    expect(out).not.toContain('data-testid="letter-preview"');
    expect(out).toContain("Mensagem fictícia");
  });

  it("a prévia não recebe identificadores, links nem chave de storage", async () => {
    detailMock.mockResolvedValue(detail());
    const { LetterPreview } = await import("@/components/create/LetterPreview");
    const tree = await CartDetailPage({ params: Promise.resolve({ id: "cart_fict_0001" }) });
    const found: Cart[] = [];
    const walk = (node: unknown) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) return node.forEach(walk);
      const el = node as { type?: unknown; props?: { children?: unknown; cart?: Cart } };
      if (el.type === LetterPreview && el.props?.cart) found.push(el.props.cart);
      walk(el.props?.children);
    };
    walk(tree);
    expect(found).toHaveLength(1);
    const json = JSON.stringify(found[0]);
    expect(json).not.toContain("slug-ficticio");
    expect(json).not.toContain("pub-ficticio");
    expect(json).not.toContain("cart_fict_0001\"");
    expect(found[0]).toMatchObject({ id: "", slug: null, publicId: null, planType: null });
    expect(found[0].media.every((m) => m.storageKey === null && m.cartId === "")).toBe(true);
  });
});
