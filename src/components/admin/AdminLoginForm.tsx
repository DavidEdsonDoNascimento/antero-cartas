"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { PrimaryButton } from "@/components/create/ui";

const INPUT_CLASS =
  "w-full rounded-xl border border-rosa/40 bg-white px-4 py-3 text-base text-grafite outline-none transition placeholder:text-grafite/35 focus:border-vinho focus:ring-2 focus:ring-vinho/15 disabled:opacity-60";

const FALLBACK_ERROR = "Não foi possível entrar agora. Tente de novo em instantes.";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Formulário de login. E-mail e senha vão só no corpo do POST (nunca na URL)
 * e o token volta em cookie HttpOnly — este componente nunca o vê.
 * `autoComplete` permite que gerenciadores de senha preencham os dois campos.
 */
export function AdminLoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    if (!EMAIL_RE.test(email.trim()) || !password) {
      setError("Informe o e-mail e a senha.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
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
      setPassword("");
    } catch {
      setError(FALLBACK_ERROR);
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
      <div>
        <label htmlFor="admin-email" className="mb-1.5 block text-sm font-medium text-grafite">
          E-mail
        </label>
        <input
          id="admin-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={INPUT_CLASS}
          disabled={loading}
        />
      </div>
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

      {error && (
        <p role="alert" className="rounded-xl bg-rosa-soft px-4 py-3 text-sm text-vinho-deep">
          {error}
        </p>
      )}

      <div className="pt-2">
        <PrimaryButton type="submit" disabled={loading}>
          {loading ? "Entrando…" : "Entrar"}
        </PrimaryButton>
      </div>
    </form>
  );
}
