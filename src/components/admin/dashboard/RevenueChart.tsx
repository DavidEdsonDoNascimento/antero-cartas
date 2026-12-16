import type { DailyRevenue } from "@/server/admin/dashboard/metrics";
import { formatBRL, formatCount, formatDayLong, formatDayShort } from "./format";

/**
 * Receita aprovada por dia (data da aprovação, horário de São Paulo). Uma
 * série só, em barras de HTML (sem biblioteca, sem JS): a coluna inteira é a
 * área de hover, o tooltip é CSS, e a mesma informação existe numa tabela
 * para leitor de tela e para quem quiser os números exatos.
 */
export function RevenueChart({ daily }: { daily: DailyRevenue[] }) {
  if (daily.length < 2) {
    return (
      <p className="text-sm text-grafite/60">
        O gráfico por dia aparece em períodos com mais de um dia.
      </p>
    );
  }

  const max = Math.max(...daily.map((d) => d.cents));
  const total = daily.reduce((sum, d) => sum + d.cents, 0);
  const dense = daily.length > 45;
  const first = daily[0].day;
  const last = daily[daily.length - 1].day;

  return (
    <figure>
      <div className="relative" role="img" aria-label={`Receita aprovada por dia, de ${formatDayShort(first)} a ${formatDayShort(last)}. Total ${formatBRL(total)}; maior dia ${formatBRL(max)}. Detalhes na tabela abaixo.`}>
        {max > 0 ? (
          <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-grafite/15">
            <span className="absolute -top-2.5 right-0 bg-white pl-1 text-[11px] tabular-nums text-grafite/55">
              {formatBRL(max)}
            </span>
          </div>
        ) : null}
        <div className={`flex h-40 items-end border-b border-grafite/25 ${dense ? "" : "gap-0.5"}`}>
          {daily.map((d, i) => {
            const pct = max > 0 ? (d.cents / max) * 100 : 0;
            const align = i < daily.length / 4 ? "left-0" : i > (daily.length * 3) / 4 ? "right-0" : "left-1/2 -translate-x-1/2";
            return (
              <div key={d.day} className="group relative flex h-full min-w-0 flex-1 items-end">
                <div
                  className="w-full rounded-t-[4px] bg-vinho/80 transition-colors group-hover:bg-vinho-deep"
                  style={{ height: d.cents > 0 ? `max(${pct}%, 2px)` : 0 }}
                />
                <div
                  className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-lg border border-rosa/30 bg-white px-2.5 py-1.5 text-xs shadow-md group-hover:block ${align}`}
                >
                  <div className="text-grafite/60">{formatDayLong(d.day)}</div>
                  <div className="font-medium tabular-nums text-grafite">{formatBRL(d.cents)}</div>
                  <div className="text-grafite/60">
                    {formatCount(d.payments)} {d.payments === 1 ? "pagamento" : "pagamentos"}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-1 flex justify-between text-[11px] tabular-nums text-grafite/55" aria-hidden>
          <span>{formatDayShort(first)}</span>
          <span>{formatDayShort(last)}</span>
        </div>
      </div>

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-grafite/65 hover:text-vinho">Ver em tabela</summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-rosa/20">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-creme-dark text-grafite/70">
              <tr>
                <th scope="col" className="px-3 py-1.5 font-medium">Dia</th>
                <th scope="col" className="px-3 py-1.5 text-right font-medium">Pagamentos</th>
                <th scope="col" className="px-3 py-1.5 text-right font-medium">Receita aprovada</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((d) => (
                <tr key={d.day} className="border-t border-rosa/15">
                  <td className="px-3 py-1">{formatDayLong(d.day)}</td>
                  <td className="px-3 py-1 text-right tabular-nums">{formatCount(d.payments)}</td>
                  <td className="px-3 py-1 text-right tabular-nums">{formatBRL(d.cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
