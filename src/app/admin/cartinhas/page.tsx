import { requireAdminPage } from "@/server/admin/guard";
import { listAdminCarts } from "@/server/admin/carts/list";
import { parseCartListQuery } from "@/server/admin/carts/query";
import { AdminNav } from "@/components/admin/AdminNav";
import { AdminPageFooter } from "@/components/admin/AdminPageFooter";
import { CartFilters } from "@/components/admin/carts/CartFilters";
import { CartList } from "@/components/admin/carts/CartList";
import { Pagination } from "@/components/admin/carts/Pagination";

/** Sempre dinâmica: sessão e dados são do momento da requisição. */
export const dynamic = "force-dynamic";

/**
 * Todas as cartinhas da plataforma (etapa 4, docs/0014): rascunhos, aguardando
 * pagamento e publicadas. A sessão é validada ANTES de ler a busca ou
 * consultar o banco: sem ela, nada é carregado.
 */
export default async function AdminCartsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireAdminPage();

  const query = parseCartListQuery(await searchParams);
  const result = await listAdminCarts(query);
  const filtered = Boolean(query.q) || query.state !== "all" || query.payment !== "all";

  return (
    <div className="space-y-6">
      <AdminNav current="/admin/cartinhas" />
      <header>
        <h1 className="font-serif text-2xl text-vinho sm:text-3xl">Cartinhas</h1>
        <p className="mt-1 max-w-2xl text-sm text-grafite/65">
          Todas as cartinhas criadas, inclusive rascunhos e as que aguardam pagamento. Horário de Brasília.
        </p>
      </header>

      <CartFilters query={query} />

      <section aria-label="Resultado" className="space-y-4">
        <Pagination query={query} page={result.page} pageCount={result.pageCount} total={result.total} />
        <CartList
          items={result.items}
          emptyMessage={filtered ? "Nenhuma cartinha encontrada com esses filtros." : "Nenhuma cartinha criada ainda."}
        />
        {result.pageCount > 1 ? (
          <Pagination query={query} page={result.page} pageCount={result.pageCount} total={result.total} />
        ) : null}
      </section>

      <AdminPageFooter session={session} />
    </div>
  );
}
