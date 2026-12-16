import { requireAdminPage } from "@/server/admin/guard";
import { loadPlanPricingPage } from "@/server/admin/planPrices";
import { plans } from "@/config/plans";
import { AdminNav } from "@/components/admin/AdminNav";
import { AdminPageFooter } from "@/components/admin/AdminPageFooter";
import { PlanPriceEditor } from "@/components/admin/pricing/PlanPriceEditor";
import { PriceHistory } from "@/components/admin/pricing/PriceHistory";
import { formatBRL, formatDateTimeFull } from "@/components/admin/dashboard/format";

/** Sempre dinâmica: sessão e preço vigente são do momento da requisição. */
export const dynamic = "force-dynamic";

/**
 * Planos e preços (etapa 3 do painel, docs/0013). A sessão é validada ANTES
 * de qualquer consulta: sem ela, nada é carregado.
 */
export default async function AdminPlansPage() {
  const session = await requireAdminPage();
  const { prices, history } = await loadPlanPricingPage();

  return (
    <div className="space-y-8">
      <AdminNav current="/admin/planos" />
      <header>
        <h1 className="font-serif text-2xl text-vinho sm:text-3xl">Planos e preços</h1>
        <p className="mt-1 max-w-2xl text-sm text-grafite/65">
          O novo preço vale na hora para as novas contratações, no site e no pagamento, sem novo deploy. Pedidos com Pix
          ou cartão já gerados mantêm o valor com que foram criados.
        </p>
      </header>

      <section aria-label="Planos" className="grid gap-4 md:grid-cols-2">
        {plans.map((plan) => {
          const price = prices[plan.type];
          return (
            <article key={plan.type} className="rounded-2xl border border-rosa/30 bg-white p-4 shadow-sm sm:p-5">
              <h2 className="font-serif text-xl text-vinho">{plan.name}</h2>
              <p className="mt-1 text-sm text-grafite/65">{plan.features.join(" · ")}</p>

              <dl className="mt-4">
                <dt className="text-xs font-medium uppercase tracking-wider text-grafite/55">Preço atual</dt>
                <dd className="mt-1 font-serif text-3xl tabular-nums text-grafite">{formatBRL(price.amountCents)}</dd>
                <dd className="mt-1 text-xs text-grafite/60">
                  {price.source === "database" && price.effectiveSince ? (
                    <>
                      Definido no painel em {formatDateTimeFull(price.effectiveSince)} · versão {price.version}
                    </>
                  ) : (
                    <>Valor da configuração do servidor; ainda não registrado no painel.</>
                  )}
                </dd>
              </dl>

              <PlanPriceEditor
                planType={plan.type}
                planName={plan.name}
                currentCents={price.amountCents}
                version={price.version}
                source={price.source}
              />
            </article>
          );
        })}
      </section>

      <section aria-labelledby="price-history" className="rounded-2xl border border-rosa/30 bg-white/80 p-4 shadow-sm sm:p-6">
        <h2 id="price-history" className="font-serif text-lg text-vinho">
          Histórico de alterações
        </h2>
        <p className="mb-4 text-xs text-grafite/55">As 20 mais recentes, horário de Brasília. Nenhuma versão é apagada.</p>
        <PriceHistory entries={history} />
      </section>

      <AdminPageFooter session={session} />
    </div>
  );
}
