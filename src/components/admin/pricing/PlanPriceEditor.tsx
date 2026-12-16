"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatBRL } from "@/config/plans";
import { centsToReaisInput, parseReaisToCents, planPriceProblem } from "@/lib/planPrice";
import type { PlanType } from "@/lib/types";

interface Props {
  planType: PlanType;
  planName: string;
  currentCents: number;
  version: number;
  source: "database" | "config";
}

type Phase = { step: "edit" } | { step: "confirm"; cents: number } | { step: "saving"; cents: number };
type Feedback = { kind: "success" | "error"; text: string } | null;

/**
 * Alteração do preço de um plano. A confirmação é na própria tela (nunca
 * `window.confirm`, que trava a página). O navegador só converte o texto em
 * centavos para mostrar a confirmação: o servidor revalida tudo e decide a
 * versão, a moeda e a sessão (docs/0013).
 */
export function PlanPriceEditor({ planType, planName, currentCents, version, source }: Props) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [phase, setPhase] = useState<Phase>({ step: "edit" });
  const [feedback, setFeedback] = useState<Feedback>(null);
  const inputId = `price-${planType}`;
  const registeringConfig = (cents: number) => source === "config" && cents === currentCents;

  function review(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const cents = parseReaisToCents(value);
    if (cents === null) {
      setFeedback({ kind: "error", text: "Informe o valor em reais, por exemplo 24,90." });
      return;
    }
    const problem = planPriceProblem(cents);
    if (problem) {
      setFeedback({ kind: "error", text: problem });
      return;
    }
    if (source === "database" && cents === currentCents) {
      setFeedback({ kind: "error", text: "O novo preço é igual ao preço atual." });
      return;
    }
    setPhase({ step: "confirm", cents });
  }

  async function save(cents: number) {
    if (phase.step === "saving") return;
    setPhase({ step: "saving", cents });
    try {
      const res = await fetch("/api/admin/plan-prices", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ planType, amountCents: cents, expectedVersion: version }),
      });
      if (res.status === 401) {
        router.replace("/admin/login");
        router.refresh();
        return;
      }
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) {
        setFeedback({ kind: "error", text: data?.error?.message ?? "Não foi possível salvar agora. Tente de novo." });
        setPhase({ step: "edit" });
        // 409: outra aba ou sessão mudou o preço; a página mostra o valor novo.
        if (res.status === 409) router.refresh();
        return;
      }
      setValue("");
      setPhase({ step: "edit" });
      setFeedback({
        kind: "success",
        text: `Preço do plano ${planName} salvo: ${formatBRL(cents)}. Vale para as novas contratações.`,
      });
      router.refresh();
    } catch {
      setFeedback({ kind: "error", text: "Não foi possível salvar agora. Verifique a conexão e tente de novo." });
      setPhase({ step: "edit" });
    }
  }

  const busy = phase.step === "saving";

  return (
    <div className="mt-4 border-t border-rosa/20 pt-4">
      {phase.step === "edit" ? (
        <form onSubmit={review} noValidate className="space-y-3">
          <label htmlFor={inputId} className="block text-sm font-medium text-grafite">
            Novo preço
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center rounded-xl border border-rosa/40 bg-white focus-within:border-vinho focus-within:ring-2 focus-within:ring-vinho/15">
              <span className="pl-3 text-sm text-grafite/60" aria-hidden="true">
                R$
              </span>
              <input
                id={inputId}
                inputMode="decimal"
                autoComplete="off"
                placeholder={centsToReaisInput(currentCents)}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                aria-describedby={feedback ? `${inputId}-feedback` : undefined}
                className="w-full min-w-0 bg-transparent px-2 py-2.5 text-base tabular-nums outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={value.trim() === ""}
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-vinho px-5 text-sm font-semibold text-creme shadow-md transition hover:bg-vinho-deep disabled:cursor-not-allowed disabled:opacity-40"
            >
              Salvar alteração
            </button>
          </div>
        </form>
      ) : (
        <div role="alertdialog" aria-labelledby={`${inputId}-confirm`} className="space-y-3 rounded-xl bg-creme-dark/60 p-3">
          <p id={`${inputId}-confirm`} className="text-sm font-medium text-grafite">
            {registeringConfig(phase.cents)
              ? `Registrar no painel o preço atual do plano ${planName} (${formatBRL(phase.cents)})?`
              : `Alterar o preço do plano ${planName} de ${formatBRL(currentCents)} para ${formatBRL(phase.cents)}?`}
          </p>
          <p className="text-xs text-grafite/65">
            Vale para as novas contratações. Pedidos com Pix ou cartão já gerados mantêm o valor original.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => save(phase.cents)}
              disabled={busy}
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-vinho px-5 text-sm font-semibold text-creme shadow-md transition hover:bg-vinho-deep disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? "Salvando…" : "Confirmar"}
            </button>
            <button
              type="button"
              onClick={() => setPhase({ step: "edit" })}
              disabled={busy}
              className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium text-grafite/70 transition hover:text-vinho disabled:opacity-40"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <p
          id={`${inputId}-feedback`}
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`mt-3 rounded-lg px-3 py-2 text-sm ${
            feedback.kind === "error" ? "bg-vinho/10 text-vinho-deep" : "bg-emerald-50 text-emerald-900"
          }`}
        >
          {feedback.text}
        </p>
      )}
    </div>
  );
}
