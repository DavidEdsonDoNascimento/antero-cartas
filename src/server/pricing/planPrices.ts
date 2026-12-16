import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import type { PlanType } from "@/lib/types";
import type { PublicPlanPrices } from "@/lib/planPrice";

/**
 * Preço vigente dos planos — a ÚNICA fonte que o servidor usa para cobrar e
 * que as telas públicas usam para exibir (docs/0013).
 *
 * 1. A versão de maior número em `PlanPrice` para o plano, se existir.
 * 2. Senão, o preço da configuração: `PLAN_*_PRICE` (lida em tempo de
 *    execução), depois `NEXT_PUBLIC_PLAN_*_PRICE` (embutida no build) e, por
 *    fim, o valor do código. É a MESMA regra que o servidor sempre usou para
 *    cobrar, então publicar esta versão não muda o preço de ninguém.
 *
 * Depois que o painel grava a primeira versão de um plano, o banco passa a
 * mandar e a configuração deixa de ser lida para aquele plano.
 */

export const PLAN_TYPES = ["LIMITED", "PERMANENT"] as const satisfies readonly PlanType[];

export interface CurrentPlanPrice {
  planType: PlanType;
  amountCents: number;
  currency: "BRL";
  /** 0 = ainda não cadastrado no painel (preço da configuração). */
  version: number;
  /** Id da versão em `PlanPrice`; `null` quando vem da configuração. */
  priceId: string | null;
  source: "database" | "config";
  /** Desde quando a versão vale; `null` para a configuração. */
  effectiveSince: Date | null;
}

type Db = typeof prisma | Prisma.TransactionClient;

/** Mesma leitura que `config/plans.ts` fazia antes (preservada de propósito). */
function readCents(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** Preço da configuração (fallback), lido a cada chamada. */
export function configuredPlanPriceCents(planType: PlanType): number {
  return planType === "LIMITED"
    ? readCents(process.env.PLAN_LIMITED_PRICE ?? process.env.NEXT_PUBLIC_PLAN_LIMITED_PRICE, 1890)
    : readCents(process.env.PLAN_PERMANENT_PRICE ?? process.env.NEXT_PUBLIC_PLAN_PERMANENT_PRICE, 4890);
}

export async function getCurrentPlanPrice(planType: PlanType, db: Db = prisma): Promise<CurrentPlanPrice> {
  // `@@unique([planType, version])` torna "a de maior versão" determinística.
  const row = await db.planPrice.findFirst({
    where: { planType },
    orderBy: { version: "desc" },
  });
  if (!row) {
    return {
      planType,
      amountCents: configuredPlanPriceCents(planType),
      currency: "BRL",
      version: 0,
      priceId: null,
      source: "config",
      effectiveSince: null,
    };
  }
  if (row.currency !== "BRL") {
    // Nunca acontece pelo painel (que só grava BRL); falhar é melhor do que
    // cobrar numa moeda que o webhook recusaria.
    throw new Error(`Moeda inesperada no preço ${row.id}: ${row.currency}`);
  }
  return {
    planType,
    amountCents: row.amountCents,
    currency: "BRL",
    version: row.version,
    priceId: row.id,
    source: "database",
    effectiveSince: row.createdAt,
  };
}

export async function getCurrentPlanPrices(db: Db = prisma): Promise<Record<PlanType, CurrentPlanPrice>> {
  const [LIMITED, PERMANENT] = await Promise.all(PLAN_TYPES.map((type) => getCurrentPlanPrice(type, db)));
  return { LIMITED, PERMANENT };
}

/** Só o que as telas públicas precisam: sem versão, id, origem ou datas. */
export function toPublicPlanPrices(prices: Record<PlanType, CurrentPlanPrice>): PublicPlanPrices {
  return {
    LIMITED: { type: "LIMITED", amountCents: prices.LIMITED.amountCents, currency: "BRL" },
    PERMANENT: { type: "PERMANENT", amountCents: prices.PERMANENT.amountCents, currency: "BRL" },
  };
}

export async function getPublicPlanPrices(): Promise<PublicPlanPrices> {
  return toPublicPlanPrices(await getCurrentPlanPrices());
}
