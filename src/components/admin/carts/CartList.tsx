import Link from "next/link";
import type { AdminCartListItem } from "@/server/admin/carts/list";
import { CART_SITUATION_LABEL, PAYMENT_STATE_LABEL } from "@/server/admin/carts/status";
import { PLAN_LABEL, formatDateTimeFull } from "@/components/admin/dashboard/format";
import { BADGE, PAYMENT_STYLE, SITUATION_STYLE, shortId } from "./labels";

/**
 * Uma linha por cartinha. Sem a mensagem: só o que serve para reconhecê-la.
 * Cada linha leva aos detalhes (`/admin/cartinhas/{id}`, também protegida).
 */
export function CartList({ items, emptyMessage }: { items: AdminCartListItem[]; emptyMessage: string }) {
  if (items.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-rosa/40 bg-white/60 px-4 py-8 text-center text-sm text-grafite/65">
        {emptyMessage}
      </p>
    );
  }

  return (
    <ul className="divide-y divide-rosa/15 overflow-hidden rounded-2xl border border-rosa/30 bg-white shadow-sm" data-testid="cart-list">
      {items.map((c) => (
        <li key={c.id}>
          <Link
            href={`/admin/cartinhas/${c.id}`}
            prefetch={false}
            className="block px-4 py-3 transition-colors hover:bg-creme/70 focus-visible:bg-creme focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-vinho"
          >
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
              <span className="min-w-0 flex-1 basis-56 font-medium text-grafite">
                {c.title.trim() ? c.title : <span className="italic text-grafite/50">Sem título</span>}
              </span>
              <span className="flex flex-wrap gap-1.5">
                <span className={`${BADGE} ${SITUATION_STYLE[c.situation]}`}>{CART_SITUATION_LABEL[c.situation]}</span>
                <span className={`${BADGE} ${PAYMENT_STYLE[c.payment.state]}`}>
                  {PAYMENT_STATE_LABEL[c.payment.state]}
                  {c.payment.orderCount > 1 ? ` · ${c.payment.orderCount} pedidos` : ""}
                </span>
                {c.payment.onlyTestPayments ? (
                  <span className={`${BADGE} bg-grafite/10 text-grafite/70 ring-grafite/10`}>teste</span>
                ) : null}
              </span>
            </div>

            <p className="mt-1 text-sm text-grafite/75">
              Para {c.recipientName.trim() || <span className="text-grafite/50">(sem nome)</span>}
              {" · "}
              {c.buyer ? (
                <>
                  {c.buyer.name} <span className="break-all text-grafite/60">&lt;{c.buyer.email}&gt;</span>
                </>
              ) : (
                <span className="text-grafite/50">sem comprador</span>
              )}
            </p>

            <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-grafite/60">
              <span>{c.planType ? (PLAN_LABEL[c.planType] ?? c.planType) : "Sem plano"}</span>
              <span>
                {c.photoCount} {c.photoCount === 1 ? "foto" : "fotos"}
              </span>
              <span>{c.hasMusic ? "Com música" : "Sem música"}</span>
              <span>Criada {formatDateTimeFull(c.createdAt)}</span>
              <span>Atualizada {formatDateTimeFull(c.updatedAt)}</span>
              <span className="font-mono" title="Final do id da cartinha">
                {shortId(c.id)}
              </span>
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
