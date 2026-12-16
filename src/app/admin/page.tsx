import { requireAdminPage } from "@/server/admin/guard";
import { resolvePeriod, zonedDay } from "@/server/admin/dashboard/period";
import { loadDashboardMetrics, loadRecentActivity } from "@/server/admin/dashboard/metrics";
import { AdminSessionActions } from "@/components/admin/AdminSessionActions";
import { MetricCard } from "@/components/admin/dashboard/MetricCard";
import { PeriodFilter } from "@/components/admin/dashboard/PeriodFilter";
import { RevenueChart } from "@/components/admin/dashboard/RevenueChart";
import { RecentActivity } from "@/components/admin/dashboard/RecentActivity";
import { formatBRL, formatCount, formatDateTime } from "@/components/admin/dashboard/format";

/**
 * Sempre dinâmica: as credenciais só existem no runtime do servidor e os
 * números são do momento da requisição. Estática, a página seria gerada no
 * build (sem as variáveis) e serviria para sempre o resultado de "admin não
 * configurado".
 */
export const dynamic = "force-dynamic";

const plural = (n: number, one: string, many: string) => `${formatCount(n)} ${n === 1 ? one : many}`;

/**
 * Visão geral do negócio (etapa 2 do painel). A sessão é validada ANTES de
 * ler os parâmetros ou consultar o banco: sem ela, nada é carregado.
 */
export default async function AdminHomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireAdminPage();

  const now = new Date();
  const period = resolvePeriod(await searchParams, now);
  const [m, activity] = await Promise.all([loadDashboardMetrics(period), loadRecentActivity()]);

  return (
    <div className="space-y-8">
      <header className="space-y-4">
        <div>
          <h1 className="font-serif text-2xl text-vinho sm:text-3xl">Visão geral</h1>
          <p className="mt-1 text-sm text-grafite/65">
            {period.label} · dias no horário de Brasília · atualizado em {formatDateTime(now)}
          </p>
        </div>
        <PeriodFilter period={period} today={zonedDay(now)} />
        {period.invalidCustom ? (
          <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Período personalizado inválido (datas fora de ordem, inexistentes ou com mais de 366 dias).
            Mostrando os últimos 30 dias.
          </p>
        ) : null}
      </header>

      <section aria-labelledby="dash-money" className="space-y-3">
        <h2 id="dash-money" className="sr-only">Receita</h2>
        <dl className="grid gap-3 sm:grid-cols-3">
          <MetricCard label="Receita bruta aprovada" value={formatBRL(m.revenue.grossCents)} basis="Data da aprovação" emphasis>
            <p>{plural(m.sales.approvedPayments, "pagamento aprovado", "pagamentos aprovados")}</p>
            <p>Inclui os que depois foram reembolsados.</p>
          </MetricCard>
          <MetricCard label="Reembolsos e chargebacks" value={formatBRL(m.revenue.reversedCents)} basis="Data da aprovação do pagamento">
            <p>
              {plural(m.refunds.refundedCount, "reembolso", "reembolsos")} ({formatBRL(m.refunds.refundedCents)})
            </p>
            <p>
              {plural(m.refunds.chargebackCount, "chargeback", "chargebacks")} ({formatBRL(m.refunds.chargebackCents)})
            </p>
          </MetricCard>
          <MetricCard label="Receita após reembolsos conhecidos" value={formatBRL(m.revenue.netCents)} basis="Antes das taxas do Mercado Pago" emphasis>
            <p>Não é lucro nem saldo disponível para saque.</p>
            <p>Estornos parciais não são registrados.</p>
          </MetricCard>
        </dl>
      </section>

      <section aria-labelledby="dash-counts">
        <h2 id="dash-counts" className="sr-only">Cartinhas e pedidos</h2>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard label="Vendas" value={formatCount(m.sales.cartsSold)} basis="Primeira aprovação">
            <p>Cartinhas com pagamento aprovado, cada uma contada uma vez.</p>
            {m.sales.cartsWithDuplicateCharges > 0 ? (
              <p className="font-medium text-amber-800">
                {plural(m.sales.cartsWithDuplicateCharges, "com cobrança duplicada", "com cobranças duplicadas")}
              </p>
            ) : null}
          </MetricCard>
          <MetricCard label="Cartinhas criadas" value={formatCount(m.carts.created)} basis="Data de criação">
            <p>{plural(m.carts.createdWithMessage, "já tem mensagem", "já têm mensagem")}</p>
            <p>Cada visita ao editor abre um rascunho.</p>
          </MetricCard>
          <MetricCard label="Cartinhas publicadas" value={formatCount(m.carts.published)} basis="Data da publicação">
            {m.carts.publishedViaMockOnly > 0 ? (
              <p>{plural(m.carts.publishedViaMockOnly, "só com pagamento de teste", "só com pagamento de teste")}</p>
            ) : (
              <p>Publicadas após pagamento aprovado.</p>
            )}
          </MetricCard>
          <MetricCard label="Pedidos pendentes" value={formatCount(m.pending.orders)} basis="Data de criação do pedido">
            <p>{plural(m.pending.withCharge, "com Pix ou cartão gerado", "com Pix ou cartão gerado")}</p>
            <p>{formatBRL(m.pending.cents)} se todos forem pagos</p>
          </MetricCard>
        </dl>
      </section>

      <section aria-labelledby="dash-notes" className="rounded-2xl border border-rosa/30 bg-creme-dark/50 p-4 text-sm text-grafite/75 sm:p-5">
        <h2 id="dash-notes" className="font-medium text-grafite">Como ler estes números</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            Só entram pagamentos reais do Mercado Pago, pelo valor cobrado em cada pedido, antes das taxas.
            {m.mock.approvedPayments > 0
              ? ` ${plural(m.mock.approvedPayments, "pagamento de teste (mock) aprovado no período ficou", "pagamentos de teste (mock) aprovados no período ficaram")} de fora.`
              : null}
          </li>
          <li>
            Reembolsos e chargebacks são contados pela data em que o pagamento foi aprovado: o sistema não
            registra quando o dinheiro foi devolvido.
          </li>
          <li>
            Estornos parciais não aparecem: no Mercado Pago o pagamento continua aprovado e o pedido fica como
            pago. Confira no painel do Mercado Pago antes de usar estes valores em contas.
          </li>
          {m.refunds.withoutApprovalCount > 0 ? (
            <li className="font-medium text-amber-900">
              {plural(
                m.refunds.withoutApprovalCount,
                "pedido foi reembolsado ou contestado sem aprovação registrada",
                "pedidos foram reembolsados ou contestados sem aprovação registrada",
              )}{" "}
              (criados no período). Eles não entram em nenhum total; confira no Mercado Pago.
            </li>
          ) : null}
        </ul>
      </section>

      <section aria-labelledby="dash-chart" className="rounded-2xl border border-rosa/30 bg-white p-4 shadow-sm sm:p-6">
        <h2 id="dash-chart" className="font-serif text-lg text-vinho">Receita aprovada por dia</h2>
        <p className="mb-4 text-xs text-grafite/55">Data da aprovação, horário de Brasília. Inclui pagamentos depois reembolsados.</p>
        <RevenueChart daily={m.daily} />
      </section>

      <section aria-labelledby="dash-recent" className="rounded-2xl border border-rosa/30 bg-white/80 p-4 shadow-sm sm:p-6">
        <h2 id="dash-recent" className="font-serif text-lg text-vinho">Atividade recente</h2>
        <p className="mb-4 text-xs text-grafite/55">Os mais recentes, independentemente do período escolhido.</p>
        <RecentActivity activity={activity} />
      </section>

      <footer className="text-xs text-grafite/55">
        <p>
          Sessão iniciada em {formatDateTime(session.createdAt)} · expira no máximo em{" "}
          {formatDateTime(session.expiresAt)} (ou após 2 horas sem atividade).
        </p>
        <AdminSessionActions />
      </footer>
    </div>
  );
}
