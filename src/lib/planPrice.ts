/**
 * Preço de plano — tipos e validações compartilhados entre navegador e
 * servidor. Não importa nada de `@/server/*`.
 *
 * Dinheiro é sempre centavo inteiro. O texto digitado no painel ("24,90") é
 * convertido aqui sem passar por ponto flutuante, e o servidor revalida o
 * inteiro recebido com `planPriceProblem`.
 */

import { PLAN_PRICE_MAX_CENTS, PLAN_PRICE_MIN_CENTS, formatBRL } from "@/config/plans";
import type { PlanType } from "@/lib/types";

/** Preço vigente como as telas públicas o recebem (`GET /api/plans`). */
export interface PublicPlanPrice {
  type: PlanType;
  amountCents: number;
  currency: "BRL";
}

export type PublicPlanPrices = Record<PlanType, PublicPlanPrice>;

/**
 * "24,90", "24.90", "24", "R$ 24,9" → centavos. Separador de milhar não é
 * aceito ("1.234,56" é ambíguo e o teto é R$ 500,00); mais de duas casas
 * decimais também não. Devolve `null` quando o texto não é um valor.
 */
export function parseReaisToCents(input: string): number | null {
  const match = input
    .replace(/ /g, " ")
    .trim()
    .match(/^(?:R\$\s*)?(\d{1,6})(?:[.,](\d{1,2}))?$/i);
  if (!match) return null;
  const reais = Number(match[1]);
  const cents = Number((match[2] ?? "0").padEnd(2, "0"));
  return reais * 100 + cents;
}

/** Centavos → "24,90" (para preencher o campo do painel). */
export function centsToReaisInput(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

/** Motivo pelo qual o valor não pode ser um preço de plano, ou `null` se pode. */
export function planPriceProblem(cents: unknown): string | null {
  if (typeof cents !== "number" || !Number.isSafeInteger(cents)) {
    return "Informe um valor em reais com até duas casas decimais.";
  }
  if (cents < PLAN_PRICE_MIN_CENTS || cents > PLAN_PRICE_MAX_CENTS) {
    return `O preço precisa ficar entre ${formatBRL(PLAN_PRICE_MIN_CENTS)} e ${formatBRL(PLAN_PRICE_MAX_CENTS)}.`;
  }
  return null;
}
