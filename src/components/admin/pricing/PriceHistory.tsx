import type { PlanPriceHistoryEntry } from "@/server/admin/planPrices";
import { PLAN_LABEL, formatBRL, formatDateTimeFull } from "@/components/admin/dashboard/format";

/** Últimas alterações de preço (versões gravadas em `PlanPrice`). */
export function PriceHistory({ entries }: { entries: PlanPriceHistoryEntry[] }) {
  if (entries.length === 0) {
    return <p className="text-sm text-grafite/60">Nenhuma alteração feita pelo painel ainda.</p>;
  }
  return (
    <ul className="divide-y divide-rosa/15 rounded-xl border border-rosa/20 bg-white">
      {entries.map((e) => (
        <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2.5 text-sm">
          <span className="font-medium text-grafite">{PLAN_LABEL[e.planType] ?? e.planType}</span>
          <span className="tabular-nums text-grafite/80">
            {e.previousCents !== null ? (
              <>
                {formatBRL(e.previousCents)}
                {e.previousSource === "config" ? <span className="text-grafite/55"> (configuração)</span> : null}
                {" → "}
              </>
            ) : null}
            <span className="font-semibold text-vinho">{formatBRL(e.amountCents)}</span>
          </span>
          <span className="text-xs text-grafite/55">
            versão {e.version}
            {e.sessionRef ? ` · sessão …${e.sessionRef}` : ""}
          </span>
          <time dateTime={e.createdAt.toISOString()} className="ml-auto text-xs tabular-nums text-grafite/60">
            {formatDateTimeFull(e.createdAt)}
          </time>
        </li>
      ))}
    </ul>
  );
}
