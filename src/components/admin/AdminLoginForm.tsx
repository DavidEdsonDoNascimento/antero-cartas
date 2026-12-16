"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { PrimaryButton } from "@/components/create/ui";

const INPUT_CLASS =
  "w-full rounded-xl border border-rosa/40 bg-white px-4 py-3 text-grafite outline-none transition placeholder:text-grafite/35 focus:border-vinho focus:ring-2 focus:ring-vinho/15";

const FALLBACK_ERROR = "Não foi possível entrar agora. Tente de novo em instantes.";

/**
 * Formulário de login. Senha e código vão só no corpo do POST (nunca na URL)
 * e o token volta em cookie HttpOnly — este componente nunca o vê.
 */
export function AdminLoginForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password, code }),
        credentials: "same-origin",
        cache: "no-store",
      });
      if (res.ok) {
        setPassword("");
        router.replace("/admin");
        router.refresh();
        return;
      }
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(body?.error?.message ?? FALLBACK_ERROR);
      // Um código TOTP não vale duas vezes: o próximo envio precisa de um novo.
      setCode("");
    } catch {
      setError(FALLBACK_ERROR);
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
      <div>
        <label htmlFor="admin-password" className="mb-1.5 block text-sm font-medium text-grafite">
          Senha
        </label>
        <input
          id="admin-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={INPUT_CLASS}
          disabled={loading}
        />
      </div>
      <div>
        <label htmlFor="admin-code" className="mb-1.5 block text-sm font-medium text-grafite">
          Código do aplicativo autenticador
        </label>
        <input
          id="admin-code"
          name="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]*"
          maxLength={7}
          required
          placeholder="123456"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ""))}
          className={`${INPUT_CLASS} tracking-[0.3em]`}
          disabled={loading}
        />
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-rosa-soft px-4 py-3 text-sm text-vinho-deep">
          {error}
        </p>
      )}

      <div className="pt-2">
        <PrimaryButton type="submit" disabled={loading || !password || code.replace(/\s/g, "").length !== 6}>
          {loading ? "Entrando…" : "Entrar"}
        </PrimaryButton>
      </div>
    </form>
  );
}
