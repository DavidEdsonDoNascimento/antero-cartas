"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Action = "logout" | "revoke_all";

const ENDPOINT: Record<Action, string> = {
  logout: "/api/admin/session",
  revoke_all: "/api/admin/sessions",
};

/**
 * "Sair" encerra esta sessão; "Encerrar todas" encerra todas as sessões
 * abertas (inclusive esta) e pede confirmação na própria tela — nunca por
 * `window.confirm`, que trava a página.
 */
export function AdminSessionActions() {
  const router = useRouter();
  const [busy, setBusy] = useState<Action | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: Action) {
    if (busy) return;
    setBusy(action);
    setError(null);
    try {
      const res = await fetch(ENDPOINT[action], {
        method: "DELETE",
        credentials: "same-origin",
        cache: "no-store",
      });
      // 401: a sessão já tinha acabado — o resultado é o mesmo, volta ao login.
      if (res.ok || res.status === 401) {
        router.replace("/admin/login");
        router.refresh();
        return;
      }
      setError("Não foi possível encerrar a sessão agora. Tente de novo.");
    } catch {
      setError("Não foi possível encerrar a sessão agora. Tente de novo.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-8 border-t border-rosa/30 pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => run("logout")}
          disabled={busy !== null}
          className="inline-flex items-center justify-center rounded-full bg-vinho px-6 py-2.5 text-sm font-semibold text-creme shadow-md transition hover:bg-vinho-deep disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy === "logout" ? "Saindo…" : "Sair"}
        </button>

        {confirmAll ? (
          <span className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-grafite/70">Encerrar todas as sessões, inclusive esta?</span>
            <button
              type="button"
              onClick={() => run("revoke_all")}
              disabled={busy !== null}
              className="rounded-full border border-vinho px-4 py-2 font-medium text-vinho transition hover:bg-vinho hover:text-creme disabled:opacity-40"
            >
              {busy === "revoke_all" ? "Encerrando…" : "Sim, encerrar todas"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmAll(false)}
              disabled={busy !== null}
              className="rounded-full px-3 py-2 text-grafite/60 transition hover:text-vinho"
            >
              Cancelar
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmAll(true)}
            disabled={busy !== null}
            className="rounded-full px-4 py-2.5 text-sm font-medium text-grafite/60 transition hover:text-vinho"
          >
            Encerrar todas as sessões
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-vinho-deep">
          {error}
        </p>
      )}
    </div>
  );
}
