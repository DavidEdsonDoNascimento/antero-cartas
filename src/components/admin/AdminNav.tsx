import Link from "next/link";

const LINKS = [
  { href: "/admin", label: "Visão geral" },
  { href: "/admin/cartinhas", label: "Cartinhas" },
  { href: "/admin/planos", label: "Planos e preços" },
] as const;

/**
 * Navegação do painel. Fica em cada página protegida (não no layout, que
 * também envolve o login). Só lista o que existe.
 */
export function AdminNav({ current }: { current: (typeof LINKS)[number]["href"] }) {
  return (
    <nav aria-label="Painel administrativo" className="-mt-2 mb-6 sm:-mt-4">
      <ul className="flex flex-wrap gap-2">
        {LINKS.map((link) => {
          const active = link.href === current;
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-10 items-center rounded-full px-4 text-sm font-medium transition ${
                  active
                    ? "bg-vinho text-creme shadow-sm"
                    : "border border-rosa/40 bg-white/70 text-grafite/75 hover:border-vinho/40 hover:text-vinho"
                }`}
              >
                {link.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
