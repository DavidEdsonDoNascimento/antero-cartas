import { isExpired } from "@/lib/expiry";
import { reversedStatusFrom } from "@/server/cartService";

/**
 * Situação da cartinha e do pagamento, como o painel mostra. Puro.
 *
 * O banco grava `Cart.status`, mas na prática só três valores são escritos
 * pelo código: `DRAFT` (criação), `AWAITING_PAYMENT` (primeiro pedido) e
 * `PUBLISHED` (pagamento aprovado). `PAID`, `EXPIRED` e `CANCELLED` existem no
 * enum e nunca são gravados — se aparecerem, são mostrados como estão.
 *
 * Duas situações são CALCULADAS na leitura, nunca gravadas:
 * - **expirada**: publicada com `expiresAt` no passado (`isExpired`, a mesma
 *   regra da rota pública `/c/`);
 * - **acesso suspenso**: publicada, sem nenhum pedido `PAID` e com algum
 *   `REFUNDED`/`CHARGED_BACK` (`reversedStatusFrom`, a mesma regra de
 *   `getPublicCart`).
 */

export type CartSituation =
  | "draft"
  | "awaiting_payment"
  | "published"
  | "published_expired"
  | "published_suspended"
  | "legacy_paid"
  | "legacy_expired"
  | "cancelled"
  | "unknown";

export const CART_SITUATION_LABEL: Record<CartSituation, string> = {
  draft: "Rascunho",
  awaiting_payment: "Aguardando pagamento",
  published: "Publicada",
  published_expired: "Publicada · expirada",
  published_suspended: "Publicada · acesso suspenso",
  legacy_paid: "Paga (status gravado, sem publicação)",
  legacy_expired: "Expirada (status gravado)",
  cancelled: "Cancelada",
  unknown: "Status desconhecido",
};

export interface OrderStatusLike {
  status: string;
  provider: string;
  paidAt: Date | null;
}

export function cartSituation(
  cart: { status: string; expiresAt: Date | null },
  orders: readonly OrderStatusLike[],
  now: Date,
): CartSituation {
  switch (cart.status) {
    case "DRAFT":
      return "draft";
    case "AWAITING_PAYMENT":
      return "awaiting_payment";
    case "PUBLISHED":
      // Mesma ordem de `getPublicCart`: a expiração é conferida antes do estorno.
      if (isExpired(cart.expiresAt, now)) return "published_expired";
      if (reversedStatusFrom(orders.map((o) => o.status))) return "published_suspended";
      return "published";
    case "PAID":
      return "legacy_paid";
    case "EXPIRED":
      return "legacy_expired";
    case "CANCELLED":
      return "cancelled";
    default:
      return "unknown";
  }
}

/** O que `/c/{slug}` faz hoje com esta cartinha. */
export type PublicAccess = "not_published" | "active" | "expired" | "suspended";

export function publicAccess(situation: CartSituation, slug: string | null): PublicAccess {
  if (!slug) return "not_published";
  if (situation === "published") return "active";
  if (situation === "published_expired") return "expired";
  if (situation === "published_suspended") return "suspended";
  return "not_published";
}

export const PUBLIC_ACCESS_LABEL: Record<PublicAccess, string> = {
  not_published: "Sem acesso público (não publicada)",
  active: "Acessível pelo link",
  expired: "Link mostra “cartinha expirou”",
  suspended: "Link mostra “não encontrada” (pagamento revertido)",
};

/**
 * Situação financeira consolidada dos pedidos da cartinha. Mesma prioridade de
 * `reversedStatusFrom` e dos filtros da listagem (`paymentWhere`):
 * pago > revertido > pendente > sem pagamento aprovado > sem pedido.
 */
export type PaymentState = "none" | "paid" | "refunded" | "charged_back" | "pending" | "unpaid";

export const PAYMENT_STATE_LABEL: Record<PaymentState, string> = {
  none: "Sem pedido",
  paid: "Pago",
  refunded: "Reembolsado",
  charged_back: "Chargeback",
  pending: "Pagamento pendente",
  unpaid: "Sem pagamento aprovado",
};

export interface PaymentSummary {
  state: PaymentState;
  orderCount: number;
  /** Pedidos `PAID` (mais de um = cobrança duplicada). */
  paidCount: number;
  /** Todos os pedidos aprovados são de teste (`provider = "mock"`). */
  onlyTestPayments: boolean;
}

export function summarizePayment(orders: readonly OrderStatusLike[]): PaymentSummary {
  const statuses = orders.map((o) => o.status);
  const paid = orders.filter((o) => o.status === "PAID");
  let state: PaymentState;
  if (orders.length === 0) state = "none";
  else if (paid.length > 0) state = "paid";
  else if (statuses.includes("CHARGED_BACK")) state = "charged_back";
  else if (statuses.includes("REFUNDED")) state = "refunded";
  else if (statuses.includes("PENDING")) state = "pending";
  else state = "unpaid";

  const approved = orders.filter((o) => o.paidAt !== null);
  return {
    state,
    orderCount: orders.length,
    paidCount: paid.length,
    onlyTestPayments: approved.length > 0 && approved.every((o) => o.provider === "mock"),
  };
}
