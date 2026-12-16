import { getPublicPlanPrices } from "@/server/pricing/planPrices";
import { jsonError, jsonOk } from "@/server/errors";

export const dynamic = "force-dynamic";

/**
 * Preço vigente dos planos para as telas públicas (criador e checkout).
 * Somente leitura e sem dados internos: só plano, valor em centavos e moeda —
 * nada de versão, id, origem, datas ou auditoria. `no-store` (via `jsonOk`):
 * nenhum cache intermediário pode segurar um preço antigo depois de uma
 * alteração no painel (docs/0013).
 */
export async function GET(): Promise<Response> {
  try {
    return jsonOk({ plans: await getPublicPlanPrices() });
  } catch (err) {
    return jsonError(err);
  }
}
