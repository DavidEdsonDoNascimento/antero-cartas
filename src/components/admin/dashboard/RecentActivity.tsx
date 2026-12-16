import type { RecentActivity as Activity } from "@/server/admin/dashboard/metrics";
import { METHOD_LABEL, ORDER_STATUS_LABEL, PLAN_LABEL, formatBRL, formatDate, formatDateTime } from "./format";

const STATUS_STYLE: Record<string, string> = {
  PAID: "bg-emerald-50 text-emerald-800 ring-emerald-600/20",
  PENDING: "bg-amber-50 text-amber-800 ring-amber-600/20",
  REFUNDED: "bg-rose-50 text-rose-800 ring-rose-600/20",
  CHARGED_BACK: "bg-rose-50 text-rose-800 ring-rose-600/20",
};
const NEUTRAL = "bg-grafite/5 text-grafite/70 ring-grafite/10";

/**
 * Últimos pedidos e publicações. Só referência curta, estado, plano, valor e
 * datas — nada de nome, contato, documento, conteúdo da cartinha ou link.
 * Não há links: a tela de detalhes ainda não existe.
 */
export function RecentActivity({ activity }: { activity: Activity }) {
  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="lg:col-span-3">
        <h3 className="text-sm font-medium text-grafite/80">Últimos pedidos</h3>
        {activity.orders.length === 0 ? (
          <p className="mt-2 text-sm text-grafite/60">Nenhum pedido ainda.</p>
        ) : (
          <ul className="mt-2 divide-y divide-rosa/15 rounded-xl border border-rosa/20 bg-white">
            {activity.orders.map((o) => (
              <li key={o.ref} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLE[o.status] ?? NEUTRAL}`}
                >
                  {ORDER_STATUS_LABEL[o.status] ?? o.status}
                </span>
                <span className="tabular-nums font-medium">{formatBRL(o.amountCents)}</span>
                <span className="text-grafite/65">
                  {PLAN_LABEL[o.planType] ?? o.planType}
                  {METHOD_LABEL[o.paymentMethod] ? ` · ${METHOD_LABEL[o.paymentMethod]}` : ""}
                </span>
                {o.isMock ? (
                  <span className="rounded bg-grafite/10 px-1.5 py-0.5 text-[11px] uppercase tracking-wide text-grafite/70">
                    teste
                  </span>
                ) : null}
                <span className="ml-auto text-xs tabular-nums text-grafite/55">
                  <span className="font-mono" title="Final do id do pedido (referência externa no Mercado Pago)">
                    …{o.ref}
                  </span>{" "}
                  · {o.paidAt ? `aprovado ${formatDateTime(o.paidAt)}` : `criado ${formatDateTime(o.createdAt)}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="lg:col-span-2">
        <h3 className="text-sm font-medium text-grafite/80">Últimas publicações</h3>
        {activity.publications.length === 0 ? (
          <p className="mt-2 text-sm text-grafite/60">Nenhuma cartinha publicada ainda.</p>
        ) : (
          <ul className="mt-2 divide-y divide-rosa/15 rounded-xl border border-rosa/20 bg-white">
            {activity.publications.map((p) => (
              <li key={p.ref} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                <span className="font-medium">{p.planType ? (PLAN_LABEL[p.planType] ?? p.planType) : "—"}</span>
                <span className="text-xs text-grafite/60">
                  {p.expiresAt ? `até ${formatDate(p.expiresAt)}` : "sem expiração"}
                </span>
                <span className="ml-auto text-xs tabular-nums text-grafite/55">{formatDateTime(p.publishedAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
