import type { Metadata } from "next";
import type { ReactNode } from "react";

/**
 * Moldura do painel administrativo. NÃO autoriza nada: cada página chama
 * `requireAdminPage()` (ver src/server/admin/guard.ts), porque layouts não
 * re-renderizam a cada navegação.
 *
 * Nunca indexável (também por `X-Robots-Tag` em next.config.ts e `robots.ts`)
 * e sem metadados sociais: o título genérico não diz nada sobre o painel.
 */
export const metadata: Metadata = {
  title: { absolute: "Painel administrativo · Antero Cartas" },
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  openGraph: null,
  twitter: null,
  alternates: { canonical: null },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-creme text-grafite">
      <header className="border-b border-rosa/30 bg-white/70">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3 sm:px-6">
          <span className="font-serif text-lg text-vinho">Antero Cartas</span>
          <span className="text-xs font-medium uppercase tracking-wider text-grafite/50">
            Área administrativa
          </span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 sm:py-12">{children}</main>
    </div>
  );
}
