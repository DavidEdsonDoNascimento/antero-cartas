import Link from "next/link";
import {
  PRESET_LABELS,
  PRESET_QUERY,
  type DashboardPeriod,
  type PeriodPreset,
} from "@/server/admin/dashboard/period";

const PRESETS: PeriodPreset[] = ["today", "7d", "30d"];

/**
 * Filtro de período sem JavaScript: os atalhos são links e o período
 * personalizado é um formulário GET — o resultado vive na URL (dá para
 * recarregar e voltar) e a página continua sendo renderizada no servidor.
 */
export function PeriodFilter({ period, today }: { period: DashboardPeriod; today: string }) {
  const isCustom = period.key === "custom";
  return (
    <div className="flex flex-wrap items-start gap-2">
      <nav aria-label="Período" className="flex flex-wrap gap-2">
        {PRESETS.map((preset) => {
          const active = period.key === preset;
          return (
            <Link
              key={preset}
              href={`/admin?periodo=${PRESET_QUERY[preset]}`}
              aria-current={active ? "page" : undefined}
              prefetch={false}
              className={`rounded-full border px-3.5 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vinho ${
                active
                  ? "border-vinho bg-vinho text-white"
                  : "border-rosa/40 bg-white text-grafite/80 hover:border-vinho/50 hover:text-vinho"
              }`}
            >
              {PRESET_LABELS[preset]}
            </Link>
          );
        })}
      </nav>

      <details className="flex flex-col items-start" open={isCustom || undefined}>
        <summary
          className={`inline-block cursor-pointer list-none rounded-full border px-3.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vinho [&::-webkit-details-marker]:hidden ${
            isCustom
              ? "border-vinho bg-vinho text-white"
              : "border-rosa/40 bg-white text-grafite/80 hover:border-vinho/50 hover:text-vinho"
          }`}
        >
          Personalizado
        </summary>
        <form
          action="/admin"
          method="get"
          className="mt-2 flex flex-wrap items-end gap-3 rounded-xl border border-rosa/30 bg-white p-3 shadow-sm"
        >
          <input type="hidden" name="periodo" value="personalizado" />
          <label className="flex flex-col text-xs text-grafite/70">
            De
            <input
              type="date"
              name="de"
              required
              max={today}
              defaultValue={isCustom ? period.from : undefined}
              className="mt-1 rounded-lg border border-rosa/40 px-2 py-1.5 text-sm text-grafite"
            />
          </label>
          <label className="flex flex-col text-xs text-grafite/70">
            Até
            <input
              type="date"
              name="ate"
              required
              max={today}
              defaultValue={isCustom ? period.to : undefined}
              className="mt-1 rounded-lg border border-rosa/40 px-2 py-1.5 text-sm text-grafite"
            />
          </label>
          <button
            type="submit"
            className="rounded-lg bg-vinho px-3.5 py-1.5 text-sm font-medium text-white hover:bg-vinho-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vinho"
          >
            Aplicar
          </button>
        </form>
      </details>
    </div>
  );
}
