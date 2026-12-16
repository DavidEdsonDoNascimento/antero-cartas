"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchPlanPrices } from "@/lib/api";
import type { PublicPlanPrices } from "@/lib/planPrice";

export type PlanPricesState =
  | { status: "loading" }
  | { status: "ready"; prices: PublicPlanPrices }
  | { status: "error" };

/**
 * Preço vigente dos planos, buscado no servidor quando a tela monta (e de
 * novo com `reload`). Nenhum valor vem do bundle: enquanto carrega ou se
 * falhar, a tela não mostra preço nenhum em vez de mostrar um antigo.
 */
export function usePlanPrices(): { state: PlanPricesState; reload: () => Promise<PublicPlanPrices | null> } {
  const [state, setState] = useState<PlanPricesState>({ status: "loading" });

  const reload = useCallback(async () => {
    try {
      const { plans } = await fetchPlanPrices();
      setState({ status: "ready", prices: plans });
      return plans;
    } catch {
      setState({ status: "error" });
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchPlanPrices()
      .then(({ plans }) => {
        if (!cancelled) setState({ status: "ready", prices: plans });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { state, reload };
}
