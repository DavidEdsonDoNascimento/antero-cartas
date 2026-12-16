import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import {
  CART_PAGE_SIZE,
  interpretSearch,
  type CartListQuery,
  type CartSort,
  type CartStateFilter,
  type PaymentFilter,
} from "@/server/admin/carts/query";
import {
  cartSituation,
  summarizePayment,
  type CartSituation,
  type PaymentSummary,
} from "@/server/admin/carts/status";

/**
 * Listagem administrativa de TODAS as cartinhas (etapa 4, docs/0014).
 *
 * - Paginação no banco (`skip`/`take` + `count`): nunca carrega todas as
 *   cartinhas. Cada página traz no máximo `CART_PAGE_SIZE` linhas.
 * - Só os campos da tabela: a mensagem, o token de edição, CPF, telefone e
 *   dados de cobrança NUNCA são lidos aqui.
 * - Busca: trecho (sem diferenciar maiúsculas) em título, destinatário,
 *   remetente, nome e e-mail do comprador; exata em id, slug, publicId, id do
 *   pedido e id do pagamento no Mercado Pago; URL colada (`/c/…`,
 *   `/presente/…`, `/pedido/…`, `/checkout/…`) vira busca exata no campo certo.
 *
 * Quem chama é a página `/admin/cartinhas`, que já passou por
 * `requireAdminPage()` (garantido por `adminWiring.test.ts`).
 */

export interface AdminCartListItem {
  id: string;
  title: string;
  recipientName: string;
  status: string;
  situation: CartSituation;
  planType: string | null;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
  expiresAt: Date | null;
  /** Comprador do pedido pago mais recente; sem pago, do pedido mais recente. */
  buyer: { name: string; email: string } | null;
  payment: PaymentSummary;
  photoCount: number;
  hasMusic: boolean;
}

export interface AdminCartListResult {
  items: AdminCartListItem[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
}

const ORDER_REVERSED = ["REFUNDED", "CHARGED_BACK"] as const;

function searchWhere(q: string): Prisma.CartWhereInput | null {
  const search = interpretSearch(q);
  if (search.kind === "none") return null;

  if (search.kind === "url") {
    switch (search.field) {
      case "slug":
        return { slug: search.value };
      case "publicId":
        return { publicId: search.value };
      case "cart":
        return { id: search.value };
      case "order":
        return { orders: { some: { id: search.value } } };
    }
  }

  const or: Prisma.CartWhereInput[] = [];
  if (search.token) {
    const t = search.token;
    or.push(
      { id: t },
      { slug: t },
      { publicId: t },
      { orders: { some: { OR: [{ id: t }, { providerPaymentId: t }] } } },
    );
  }
  if (search.text) {
    const contains = { contains: search.text, mode: "insensitive" as const };
    or.push(
      { title: contains },
      { recipientName: contains },
      { senderName: contains },
      { orders: { some: { OR: [{ customerName: contains }, { customerEmail: contains }] } } },
    );
  }
  // Termo de 1 caractere sem cara de identificador: nenhum resultado, em vez
  // de ignorar a busca e mostrar tudo.
  return or.length ? { OR: or } : { id: { in: [] } };
}

function stateWhere(state: CartStateFilter, now: Date): Prisma.CartWhereInput | null {
  switch (state) {
    case "all":
      return null;
    case "draft":
      return { status: "DRAFT" };
    case "awaiting_payment":
      return { status: "AWAITING_PAYMENT" };
    case "published":
      return { status: "PUBLISHED", OR: [{ expiresAt: null }, { expiresAt: { gte: now } }] };
    case "expired":
      // Calculada (`isExpired`) ou, se algum dia for gravada, persistida.
      return { OR: [{ status: "PUBLISHED", expiresAt: { lt: now } }, { status: "EXPIRED" }] };
    case "suspended":
      return {
        status: "PUBLISHED",
        orders: { none: { status: "PAID" }, some: { status: { in: [...ORDER_REVERSED] } } },
      };
  }
}

/** Espelho em SQL de `summarizePayment` — as duas regras precisam continuar iguais. */
function paymentWhere(payment: PaymentFilter): Prisma.CartWhereInput | null {
  switch (payment) {
    case "all":
      return null;
    case "none":
      return { orders: { none: {} } };
    case "paid":
      return { orders: { some: { status: "PAID" } } };
    case "reversed":
      return { orders: { none: { status: "PAID" }, some: { status: { in: [...ORDER_REVERSED] } } } };
    case "pending":
      return {
        orders: { none: { status: { in: ["PAID", ...ORDER_REVERSED] } }, some: { status: "PENDING" } },
      };
    case "unpaid":
      return { orders: { some: {}, none: { status: { in: ["PAID", "PENDING", ...ORDER_REVERSED] } } } };
  }
}

function orderBy(sort: CartSort): Prisma.CartOrderByWithRelationInput[] {
  // `id` desempata linhas com a mesma data: a paginação nunca repete nem pula.
  switch (sort) {
    case "created_asc":
      return [{ createdAt: "asc" }, { id: "asc" }];
    case "updated_desc":
      return [{ updatedAt: "desc" }, { id: "desc" }];
    default:
      return [{ createdAt: "desc" }, { id: "desc" }];
  }
}

export function buildCartListWhere(query: CartListQuery, now: Date): Prisma.CartWhereInput {
  const parts = [searchWhere(query.q), stateWhere(query.state, now), paymentWhere(query.payment)].filter(
    (p): p is Prisma.CartWhereInput => p !== null,
  );
  return parts.length ? { AND: parts } : {};
}

export async function listAdminCarts(query: CartListQuery, now: Date = new Date()): Promise<AdminCartListResult> {
  const where = buildCartListWhere(query, now);
  const total = await prisma.cart.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / CART_PAGE_SIZE));
  const page = Math.min(query.page, pageCount);

  const rows = await prisma.cart.findMany({
    where,
    orderBy: orderBy(query.sort),
    skip: (page - 1) * CART_PAGE_SIZE,
    take: CART_PAGE_SIZE,
    select: {
      id: true,
      title: true,
      recipientName: true,
      status: true,
      planType: true,
      createdAt: true,
      updatedAt: true,
      publishedAt: true,
      expiresAt: true,
      musicVideoId: true,
      _count: { select: { media: true } },
      orders: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { status: true, provider: true, paidAt: true, customerName: true, customerEmail: true },
      },
    },
  });

  const items = rows.map((row): AdminCartListItem => {
    const buyerOrder = row.orders.find((o) => o.status === "PAID") ?? row.orders[0] ?? null;
    return {
      id: row.id,
      title: row.title,
      recipientName: row.recipientName,
      status: row.status,
      situation: cartSituation(row, row.orders, now),
      planType: row.planType,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      publishedAt: row.publishedAt,
      expiresAt: row.expiresAt,
      buyer: buyerOrder ? { name: buyerOrder.customerName, email: buyerOrder.customerEmail } : null,
      payment: summarizePayment(row.orders),
      photoCount: row._count.media,
      hasMusic: row.musicVideoId !== null,
    };
  });

  return { items, total, page, pageCount, pageSize: CART_PAGE_SIZE };
}
