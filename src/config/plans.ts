/**
 * Planos — catálogo centralizado (nome, prazo e itens).
 *
 * O PREÇO não mora aqui: ele é do servidor (`src/server/pricing/planPrices.ts`),
 * versionado no banco pelo painel (`/admin/planos`) e, sem versão cadastrada,
 * lido das variáveis PLAN_*_PRICE em tempo de execução. As telas públicas
 * recebem o valor do servidor (landing renderizada por requisição e
 * `GET /api/plans`) — nunca de uma constante embutida no bundle no build.
 */

import type { PlanType } from "@/lib/types";

function readDays(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Limites aceitos para um preço cadastrado no painel (em centavos). Servem
 * para barrar erro de digitação (ex.: 2490 virar 24900), não são regra de
 * negócio; o servidor revalida tudo. Mudá-los exige deploy de propósito.
 */
export const PLAN_PRICE_MIN_CENTS = 500; // R$ 5,00
export const PLAN_PRICE_MAX_CENTS = 50_000; // R$ 500,00

export const PLAN_LIMITED_DURATION_DAYS = readDays(
  process.env.PLAN_LIMITED_DURATION_DAYS ??
    process.env.NEXT_PUBLIC_PLAN_LIMITED_DURATION_DAYS,
  365,
);

export interface PlanConfig {
  type: PlanType;
  name: string;
  durationDays: number | null;
  highlight: boolean;
  badge?: string;
  features: string[];
}

export const plans: PlanConfig[] = [
  {
    type: "LIMITED",
    name: "Essencial",
    durationDays: PLAN_LIMITED_DURATION_DAYS,
    highlight: false,
    features: [
      "Link e QR Code exclusivos",
      "Fotos, música e contador de tempo",
      `Disponível por ${PLAN_LIMITED_DURATION_DAYS} dias`,
    ],
  },
  {
    type: "PERMANENT",
    name: "Para Sempre",
    durationDays: null,
    highlight: true,
    badge: "Mais escolhido",
    features: [
      "Link e QR Code exclusivos",
      "Fotos, música e contador de tempo",
      "Sem data para expirar",
    ],
  },
];

export function getPlan(type: PlanType): PlanConfig {
  const plan = plans.find((p) => p.type === type);
  if (!plan) throw new Error(`Plano desconhecido: ${type}`);
  return plan;
}

export function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}
