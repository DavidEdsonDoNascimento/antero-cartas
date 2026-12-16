import { prisma } from "@/lib/db";
import { getPlan } from "@/config/plans";
import { planPriceProblem } from "@/lib/planPrice";
import type { PlanType } from "@/lib/types";
import { ApiError } from "@/server/errors";
import { recordAdminAudit } from "@/server/admin/audit";
import { getCurrentPlanPrice, getCurrentPlanPrices, type CurrentPlanPrice } from "@/server/pricing/planPrices";

/**
 * Alteração de preço pelo painel (etapa 3, docs/0013).
 *
 * Cada alteração grava uma versão NOVA em `PlanPrice` (nunca edita) e a
 * auditoria na MESMA transação. A concorrência é otimista: o painel envia a
 * versão que estava vendo (`expectedVersion`) e o servidor só grava a versão
 * seguinte se ela ainda for a vigente. Duas abas salvando ao mesmo tempo, a
 * partir da mesma versão, tentam gravar o mesmo número e o índice único
 * `(planType, version)` deixa passar só uma.
 *
 * Duplo clique ou retry da MESMA alteração (mesma sessão, mesmo valor, versão
 * seguinte já gravada) devolve sucesso sem criar outra versão.
 */

export interface PlanPriceChangeInput {
  planType: PlanType;
  amountCents: number;
  expectedVersion: number;
  sessionId: string;
}

export type PlanPriceChangeResult =
  | { kind: "created"; previous: CurrentPlanPrice; current: CurrentPlanPrice }
  | { kind: "already_applied"; current: CurrentPlanPrice };

class StaleVersionError extends Error {}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === "P2002";
}

export async function changePlanPrice(input: PlanPriceChangeInput): Promise<PlanPriceChangeResult> {
  const problem = planPriceProblem(input.amountCents);
  if (problem) throw new ApiError("invalid", problem);
  if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0) {
    throw new ApiError("invalid", "Versão de preço inválida.");
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const previous = await getCurrentPlanPrice(input.planType, tx);
      if (previous.version !== input.expectedVersion) throw new StaleVersionError();
      // Repetir o valor só faz sentido para registrar no banco o preço que
      // vinha da configuração (primeira versão). Depois disso é engano.
      if (previous.source === "database" && previous.amountCents === input.amountCents) {
        throw new ApiError("invalid", "O novo preço é igual ao preço atual.");
      }

      const created = await tx.planPrice.create({
        data: {
          planType: input.planType,
          amountCents: input.amountCents,
          currency: "BRL",
          version: input.expectedVersion + 1,
          createdBySessionId: input.sessionId,
        },
      });

      await recordAdminAudit(
        {
          action: "plan_price_changed",
          sessionId: input.sessionId,
          targetType: "plan_price",
          targetId: created.id,
          metadata: {
            result: "created",
            planType: input.planType,
            fromCents: previous.amountCents,
            fromSource: previous.source,
            fromVersion: previous.version,
            toCents: created.amountCents,
            toVersion: created.version,
            currency: "BRL",
          },
        },
        tx,
      );

      return {
        kind: "created" as const,
        previous,
        current: {
          planType: input.planType,
          amountCents: created.amountCents,
          currency: "BRL" as const,
          version: created.version,
          priceId: created.id,
          source: "database" as const,
          effectiveSince: created.createdAt,
        },
      };
    });
  } catch (err) {
    if (!(err instanceof StaleVersionError) && !isUniqueViolation(err)) throw err;
    return resolveStaleChange(input);
  }
}

/**
 * A versão esperada já não é a vigente. Ou é a mesma alteração chegando de
 * novo (duplo clique, retry de rede), ou outra sessão/aba mudou o preço antes.
 */
async function resolveStaleChange(input: PlanPriceChangeInput): Promise<PlanPriceChangeResult> {
  const latest = await prisma.planPrice.findFirst({
    where: { planType: input.planType },
    orderBy: { version: "desc" },
  });
  const current = await getCurrentPlanPrice(input.planType);

  const sameChange =
    latest !== null &&
    latest.version === input.expectedVersion + 1 &&
    latest.amountCents === input.amountCents &&
    latest.createdBySessionId === input.sessionId;

  await recordAdminAudit({
    action: "plan_price_change_rejected",
    sessionId: input.sessionId,
    targetType: "plan_price",
    targetId: latest?.id ?? null,
    metadata: {
      result: sameChange ? "already_applied" : "version_conflict",
      planType: input.planType,
      requestedCents: input.amountCents,
      expectedVersion: input.expectedVersion,
      currentVersion: current.version,
      currentCents: current.amountCents,
    },
  });

  if (sameChange) return { kind: "already_applied", current };

  throw new ApiError(
    "conflict",
    `O preço do plano ${getPlan(input.planType).name} foi alterado em outra aba ou sessão. ` +
      "Os valores foram atualizados: confira antes de tentar de novo.",
  );
}

export interface PlanPriceHistoryEntry {
  id: string;
  planType: PlanType;
  version: number;
  amountCents: number;
  /** Valor que vigorava antes desta versão; `null` se não for possível saber. */
  previousCents: number | null;
  previousSource: "database" | "config" | null;
  createdAt: Date;
  /** Final do id da sessão (nunca o id inteiro nem o token). */
  sessionRef: string | null;
}

/** As últimas alterações, mais recentes primeiro. */
export async function listPlanPriceHistory(limit = 20): Promise<PlanPriceHistoryEntry[]> {
  const rows = await prisma.planPrice.findMany({
    orderBy: [{ createdAt: "desc" }, { version: "desc" }],
    take: limit,
  });
  if (rows.length === 0) return [];

  const later = rows.filter((r) => r.version > 1);
  const firsts = rows.filter((r) => r.version === 1);
  const [previousRows, firstAudits] = await Promise.all([
    later.length
      ? prisma.planPrice.findMany({
          where: { OR: later.map((r) => ({ planType: r.planType, version: r.version - 1 })) },
          select: { planType: true, version: true, amountCents: true },
        })
      : Promise.resolve([]),
    // A versão 1 substituiu o preço da configuração, que só a auditoria guarda.
    firsts.length
      ? prisma.adminAuditLog.findMany({
          where: { action: "plan_price_changed", targetId: { in: firsts.map((r) => r.id) } },
          select: { targetId: true, metadata: true },
        })
      : Promise.resolve([]),
  ]);

  const previousByKey = new Map(previousRows.map((p) => [`${p.planType}:${p.version}`, p.amountCents]));
  const configByTarget = new Map(
    firstAudits.map((a) => {
      const from = (a.metadata as { fromCents?: unknown } | null)?.fromCents;
      return [a.targetId, typeof from === "number" ? from : null] as const;
    }),
  );

  return rows.map((r) => {
    const previousCents =
      r.version > 1 ? (previousByKey.get(`${r.planType}:${r.version - 1}`) ?? null) : (configByTarget.get(r.id) ?? null);
    return {
      id: r.id,
      planType: r.planType,
      version: r.version,
      amountCents: r.amountCents,
      previousCents,
      previousSource: previousCents === null ? null : r.version > 1 ? "database" : "config",
      createdAt: r.createdAt,
      sessionRef: r.createdBySessionId ? r.createdBySessionId.slice(-6) : null,
    };
  });
}

/** Dados da página `/admin/planos`. */
export async function loadPlanPricingPage() {
  const [prices, history] = await Promise.all([getCurrentPlanPrices(), listPlanPriceHistory()]);
  return { prices, history };
}
