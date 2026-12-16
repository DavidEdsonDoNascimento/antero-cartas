import type { CartSituation, PaymentState } from "@/server/admin/carts/status";

/** Cores dos selos de situação. O texto sempre acompanha: nada é só cor. */
const GREEN = "bg-emerald-50 text-emerald-800 ring-emerald-600/20";
const AMBER = "bg-amber-50 text-amber-900 ring-amber-600/20";
const ROSE = "bg-rose-50 text-rose-800 ring-rose-600/20";
const NEUTRAL = "bg-grafite/5 text-grafite/75 ring-grafite/15";

export const SITUATION_STYLE: Record<CartSituation, string> = {
  draft: NEUTRAL,
  awaiting_payment: AMBER,
  published: GREEN,
  published_expired: NEUTRAL,
  published_suspended: ROSE,
  legacy_paid: NEUTRAL,
  legacy_expired: NEUTRAL,
  cancelled: NEUTRAL,
  unknown: NEUTRAL,
};

export const PAYMENT_STYLE: Record<PaymentState, string> = {
  none: NEUTRAL,
  paid: GREEN,
  refunded: ROSE,
  charged_back: ROSE,
  pending: AMBER,
  unpaid: NEUTRAL,
};

export const BADGE = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset";

export const CART_ID_TAIL = 8;
/** Final do id, para referência curta na tela. */
export const shortId = (id: string, n = CART_ID_TAIL) => `…${id.slice(-n)}`;
