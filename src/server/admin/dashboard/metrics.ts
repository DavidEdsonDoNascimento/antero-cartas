import { prisma } from "@/lib/db";
import type { DashboardPeriod } from "@/server/admin/dashboard/period";

/**
 * Indicadores do dashboard administrativo. Só agregações no banco (`count`,
 * `aggregate`, `GROUP BY`): nenhuma consulta carrega todas as cartinhas ou
 * todos os pedidos em memória. A atividade recente é limitada a poucas linhas.
 *
 * Quem chama é a página `/admin`, que já passou por `requireAdminPage()`;
 * `adminWiring.test.ts` garante que este módulo só é importado por páginas do
 * painel (todas protegidas).
 *
 * Regras (ver também a seção "Integridade dos indicadores" em docs/0012):
 *
 * - **Pagamento real** = pedido cujo `provider` não é `"mock"`. Pedidos mock
 *   nunca entram em receita, vendas, pendentes ou reembolsos; aparecem só
 *   como contagem à parte.
 * - **Pagamento aprovado** = `paidAt` preenchido. `paidAt` só é gravado na
 *   transição `PENDING → PAID` (`finalizeOrderAsPaid`) e nunca é apagado; de
 *   `PAID` o pedido só pode ir para `REFUNDED` ou `CHARGED_BACK`. Então
 *   aprovado = `PAID | REFUNDED | CHARGED_BACK` com `paidAt`, e a data de
 *   referência é `paidAt` (data da aprovação).
 * - **Valor** = `Order.amount` (centavos, calculado pelo servidor na criação
 *   do pedido). O webhook só aprova quando o valor consultado no Mercado Pago
 *   é exatamente este, então a soma é o que foi cobrado, antes de taxas.
 * - **Reembolsos** são contados pela data da APROVAÇÃO do pagamento (coorte):
 *   o banco não guarda quando o reembolso aconteceu. Assim a receita após
 *   reembolsos de um período é sempre "aprovado no período − o que disso já
 *   foi devolvido", sem misturar pagamentos de períodos diferentes.
 * - Pedido que virou `REFUNDED`/`CHARGED_BACK` sem nunca ter sido visto como
 *   aprovado (`paidAt` nulo) fica fora dos totais — não se sabe se o valor
 *   chegou a entrar —, mas é contado à parte para a tela avisar.
 * - Estornos PARCIAIS não existem no modelo: o Mercado Pago mantém o status
 *   `approved` e o pedido continua `PAID`. A tela sempre avisa isso.
 */

const REAL = { provider: { not: "mock" } } as const;
const APPROVED_STATUSES = ["PAID", "REFUNDED", "CHARGED_BACK"] as const;
const REVERSED_STATUSES = ["REFUNDED", "CHARGED_BACK"] as const;

export interface DailyRevenue {
  /** Dia de São Paulo, `YYYY-MM-DD`. */
  day: string;
  cents: number;
  payments: number;
}

export interface DashboardMetrics {
  carts: {
    /** Cartinhas registradas (`createdAt`). Cada visita a /criar cria um rascunho. */
    created: number;
    /** Das criadas, quantas já têm alguma mensagem escrita. */
    createdWithMessage: number;
    /** Cartinhas publicadas (`publishedAt`, que é a data da aprovação do pagamento). */
    published: number;
    /** Das publicadas, quantas só têm pagamento de teste (mock). */
    publishedViaMockOnly: number;
  };
  sales: {
    /** Cartinhas distintas cuja PRIMEIRA aprovação real caiu no período. */
    cartsSold: number;
    /** Transações reais aprovadas no período (uma cartinha pode ter mais de uma). */
    approvedPayments: number;
    /** Cartinhas vendidas no período com mais de uma cobrança real aprovada. */
    cartsWithDuplicateCharges: number;
  };
  revenue: {
    /** Soma dos pagamentos reais aprovados no período, inclusive os depois reembolsados. */
    grossCents: number;
    /** Reembolsos + chargebacks conhecidos desses mesmos pagamentos. */
    reversedCents: number;
    /** `grossCents − reversedCents`. Antes de taxas; não é saldo nem lucro. */
    netCents: number;
  };
  refunds: {
    refundedCount: number;
    refundedCents: number;
    chargebackCount: number;
    chargebackCents: number;
    /** Revertidos sem aprovação registrada (fora dos totais), criados no período. */
    withoutApprovalCount: number;
  };
  pending: {
    /** Pedidos reais criados no período e ainda `PENDING`. */
    orders: number;
    /** Desses, quantos já têm cobrança gerada no provedor (Pix ou cartão). */
    withCharge: number;
    /** Valor que eles somariam, se pagos. */
    cents: number;
  };
  mock: {
    /** Pagamentos de teste aprovados no período (nunca somados à receita). */
    approvedPayments: number;
  };
  daily: DailyRevenue[];
}

/** Instante → parâmetro SQL comparável com `TIMESTAMP(3)` gravado em UTC. */
function utc(instant: Date): string {
  return instant.toISOString();
}

export async function loadDashboardMetrics(period: DashboardPeriod): Promise<DashboardMetrics> {
  const createdIn = { gte: period.start, lt: period.end };
  const start = utc(period.start);
  const end = utc(period.end);

  const approvedIn = {
    ...REAL,
    status: { in: [...APPROVED_STATUSES] },
    paidAt: { gte: period.start, lt: period.end },
  };

  const [
    created,
    createdWithMessage,
    published,
    publishedViaMockOnly,
    approved,
    reversed,
    withoutApprovalCount,
    pendingAgg,
    pendingWithCharge,
    mockApproved,
    salesRows,
    dailyRows,
  ] = await Promise.all([
    prisma.cart.count({ where: { createdAt: createdIn } }),
    prisma.cart.count({ where: { createdAt: createdIn, message: { not: "" } } }),
    prisma.cart.count({ where: { status: "PUBLISHED", publishedAt: createdIn } }),
    prisma.cart.count({
      where: {
        status: "PUBLISHED",
        publishedAt: createdIn,
        orders: {
          some: { provider: "mock", paidAt: { not: null } },
          none: { ...REAL, paidAt: { not: null } },
        },
      },
    }),
    prisma.order.aggregate({ where: approvedIn, _sum: { amount: true }, _count: { _all: true } }),
    prisma.order.groupBy({
      by: ["status"],
      where: { ...approvedIn, status: { in: [...REVERSED_STATUSES] } },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.order.count({
      where: { ...REAL, status: { in: [...REVERSED_STATUSES] }, paidAt: null, createdAt: createdIn },
    }),
    prisma.order.aggregate({
      where: { ...REAL, status: "PENDING", createdAt: createdIn },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.order.count({
      where: { ...REAL, status: "PENDING", createdAt: createdIn, providerPaymentId: { not: null } },
    }),
    prisma.order.count({
      where: { provider: "mock", status: { in: [...APPROVED_STATUSES] }, paidAt: { gte: period.start, lt: period.end } },
    }),
    // Vendas: uma cartinha conta uma vez, no dia da sua primeira aprovação
    // real. Cobranças aprovadas depois da primeira (duplicadas) somam na
    // receita, mas não viram uma segunda venda.
    prisma.$queryRaw<{ carts_sold: number; duplicate_carts: number }[]>`
      SELECT
        count(*) FILTER (WHERE first_paid >= (${start}::timestamptz AT TIME ZONE 'UTC'))::int AS carts_sold,
        count(*) FILTER (
          WHERE first_paid >= (${start}::timestamptz AT TIME ZONE 'UTC') AND approvals > 1
        )::int AS duplicate_carts
      FROM (
        SELECT "cartId", min("paidAt") AS first_paid, count(*) AS approvals
        FROM "Order"
        WHERE "provider" <> 'mock'
          AND "status" IN ('PAID', 'REFUNDED', 'CHARGED_BACK')
          AND "paidAt" IS NOT NULL
          AND "paidAt" < (${end}::timestamptz AT TIME ZONE 'UTC')
        GROUP BY "cartId"
      ) AS per_cart`,
    // Receita aprovada por dia de São Paulo (UTC gravado → horário local).
    prisma.$queryRaw<{ day: string; cents: bigint; payments: number }[]>`
      SELECT
        to_char(("paidAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS day,
        sum("amount")::bigint AS cents,
        count(*)::int AS payments
      FROM "Order"
      WHERE "provider" <> 'mock'
        AND "status" IN ('PAID', 'REFUNDED', 'CHARGED_BACK')
        AND "paidAt" >= (${start}::timestamptz AT TIME ZONE 'UTC')
        AND "paidAt" < (${end}::timestamptz AT TIME ZONE 'UTC')
      GROUP BY 1
      ORDER BY 1`,
  ]);

  const byStatus = new Map(reversed.map((r) => [r.status, r]));
  const refunded = byStatus.get("REFUNDED");
  const chargeback = byStatus.get("CHARGED_BACK");
  const refundedCents = refunded?._sum.amount ?? 0;
  const chargebackCents = chargeback?._sum.amount ?? 0;
  const grossCents = approved._sum.amount ?? 0;
  const reversedCents = refundedCents + chargebackCents;

  const dailyByDay = new Map(dailyRows.map((r) => [r.day, r]));
  const daily = period.days.map((day) => {
    const row = dailyByDay.get(day);
    return { day, cents: row ? Number(row.cents) : 0, payments: row?.payments ?? 0 };
  });

  return {
    carts: { created, createdWithMessage, published, publishedViaMockOnly },
    sales: {
      cartsSold: salesRows[0]?.carts_sold ?? 0,
      approvedPayments: approved._count._all,
      cartsWithDuplicateCharges: salesRows[0]?.duplicate_carts ?? 0,
    },
    revenue: { grossCents, reversedCents, netCents: grossCents - reversedCents },
    refunds: {
      refundedCount: refunded?._count._all ?? 0,
      refundedCents,
      chargebackCount: chargeback?._count._all ?? 0,
      chargebackCents,
      withoutApprovalCount,
    },
    pending: {
      orders: pendingAgg._count._all,
      withCharge: pendingWithCharge,
      cents: pendingAgg._sum.amount ?? 0,
    },
    mock: { approvedPayments: mockApproved },
    daily,
  };
}

// --- Atividade recente --------------------------------------------------------

export interface RecentOrder {
  /** Últimos caracteres do id do pedido (o `external_reference` no Mercado Pago). */
  ref: string;
  status: string;
  planType: string;
  amountCents: number;
  paymentMethod: string;
  isMock: boolean;
  createdAt: Date;
  paidAt: Date | null;
}

export interface RecentPublication {
  ref: string;
  planType: string | null;
  publishedAt: Date;
  expiresAt: Date | null;
}

export interface RecentActivity {
  orders: RecentOrder[];
  publications: RecentPublication[];
}

const REF_LENGTH = 8;
const shortRef = (id: string) => id.slice(-REF_LENGTH);

/**
 * Últimos pedidos e publicações, independentemente do período. O `select`
 * é explícito de propósito: nada de nome, e-mail, telefone, documento,
 * conteúdo da cartinha, slug (o link é de posse de quem comprou) nem dado do
 * Pix ou do cartão sai do banco.
 */
export async function loadRecentActivity(limit = { orders: 10, publications: 5 }): Promise<RecentActivity> {
  const [orders, publications] = await Promise.all([
    prisma.order.findMany({
      orderBy: { createdAt: "desc" },
      take: limit.orders,
      select: {
        id: true,
        status: true,
        planType: true,
        amount: true,
        paymentMethod: true,
        provider: true,
        createdAt: true,
        paidAt: true,
      },
    }),
    prisma.cart.findMany({
      where: { status: "PUBLISHED", publishedAt: { not: null } },
      orderBy: { publishedAt: "desc" },
      take: limit.publications,
      select: { id: true, planType: true, publishedAt: true, expiresAt: true },
    }),
  ]);

  return {
    orders: orders.map((o) => ({
      ref: shortRef(o.id),
      status: o.status,
      planType: o.planType,
      amountCents: o.amount,
      paymentMethod: o.paymentMethod,
      isMock: o.provider === "mock",
      createdAt: o.createdAt,
      paidAt: o.paidAt,
    })),
    publications: publications.map((c) => ({
      ref: shortRef(c.id),
      planType: c.planType,
      publishedAt: c.publishedAt!,
      expiresAt: c.expiresAt,
    })),
  };
}
