import type { HistoryCertainty, HistoryEvent } from "@/server/admin/carts/history";
import { formatDateTimeFull } from "@/components/admin/dashboard/format";
import { BADGE } from "./labels";

const CERTAINTY: Record<HistoryCertainty, { label: string; style: string }> = {
  confirmed: { label: "Registrado", style: "bg-emerald-50 text-emerald-800 ring-emerald-600/20" },
  inferred: { label: "Inferido", style: "bg-amber-50 text-amber-900 ring-amber-600/20" },
  scheduled: { label: "Previsto", style: "bg-sky-50 text-sky-800 ring-sky-600/20" },
};

/** O que o banco não guarda hoje. Mostrado sempre, para ninguém presumir o contrário. */
const NOT_RECORDED = [
  "As edições feitas pelo cliente durante a criação (textos, estilo, música, plano): só o horário da última escrita fica gravado.",
  "Fotos removidas ou trocadas e mudanças de ordem: só as fotos atuais e a data de envio de cada uma.",
  "Quando o Pix ou o pagamento com cartão foi gerado (só o id da cobrança e o vencimento do Pix).",
  "Quando um reembolso ou chargeback aconteceu, se não houver notificação do Mercado Pago registrada.",
  "Quem abriu a cartinha publicada e quantas vezes.",
];

export function CartHistory({ events }: { events: HistoryEvent[] }) {
  return (
    <section aria-labelledby="sec-history" className="rounded-2xl border border-rosa/30 bg-white p-4 shadow-sm sm:p-6">
      <h2 id="sec-history" className="font-serif text-lg text-vinho">
        Histórico
      </h2>
      <p className="mt-1 text-xs text-grafite/60">
        Montado só com o que o banco guarda. <strong>Registrado</strong>: o horário está gravado para aquele fato.{" "}
        <strong>Inferido</strong>: deduzido de outro dado ou sem horário próprio. Horário de Brasília.
      </p>

      <ol className="mt-4 space-y-3 border-l-2 border-rosa/25 pl-4" data-testid="cart-history">
        {events.map((e, i) => (
          <li key={i} className="relative">
            <span aria-hidden="true" className="absolute -left-[1.3rem] top-1.5 h-2.5 w-2.5 rounded-full bg-rosa/60" />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-xs tabular-nums text-grafite/60">
                {e.at ? formatDateTimeFull(e.at) : "sem horário registrado"}
              </span>
              <span className={`${BADGE} ${CERTAINTY[e.certainty].style}`}>{CERTAINTY[e.certainty].label}</span>
            </div>
            <p className="mt-0.5 text-sm font-medium text-grafite">{e.title}</p>
            {e.detail ? <p className="text-xs text-grafite/70">{e.detail}</p> : null}
            <p className="font-mono text-[11px] text-grafite/45">{e.source}</p>
          </li>
        ))}
      </ol>

      <div className="mt-5 rounded-xl bg-creme-dark/50 p-3 text-xs text-grafite/75">
        <p className="font-medium text-grafite">O sistema não registra:</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          {NOT_RECORDED.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
