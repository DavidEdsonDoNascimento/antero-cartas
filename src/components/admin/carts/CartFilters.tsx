import Link from "next/link";
import {
  CART_SORTS,
  CART_STATE_FILTERS,
  PAYMENT_FILTERS,
  PAYMENT_FILTER_LABEL,
  SEARCH_MAX,
  SORT_LABEL,
  STATE_FILTER_LABEL,
  type CartListQuery,
} from "@/server/admin/carts/query";

const FIELD = "mt-1 w-full rounded-lg border border-rosa/40 bg-white px-2.5 py-2 text-sm text-grafite";

/**
 * Busca e filtros sem JavaScript: formulário GET, o resultado vive na URL e a
 * página continua sendo renderizada no servidor. Trocar um filtro volta para a
 * página 1 (o campo `pagina` não é enviado).
 */
export function CartFilters({ query }: { query: CartListQuery }) {
  const filtered = query.q || query.state !== "all" || query.payment !== "all" || query.sort !== "created_desc";
  return (
    <form
      action="/admin/cartinhas"
      method="get"
      role="search"
      className="grid gap-3 rounded-2xl border border-rosa/30 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4"
    >
      <label className="text-xs font-medium text-grafite/70 sm:col-span-2 lg:col-span-4">
        Buscar
        <input
          type="search"
          name="q"
          defaultValue={query.q}
          maxLength={SEARCH_MAX}
          autoComplete="off"
          spellCheck={false}
          placeholder="Título, destinatário, comprador, e-mail, id, link /c/… ou /presente/…"
          className={FIELD}
        />
      </label>
      <label className="text-xs font-medium text-grafite/70">
        Situação da cartinha
        <select name="situacao" defaultValue={query.state} className={FIELD}>
          {CART_STATE_FILTERS.map((s) => (
            <option key={s} value={s}>
              {STATE_FILTER_LABEL[s]}
            </option>
          ))}
        </select>
      </label>
      <label className="text-xs font-medium text-grafite/70">
        Pagamento
        <select name="pagamento" defaultValue={query.payment} className={FIELD}>
          {PAYMENT_FILTERS.map((p) => (
            <option key={p} value={p}>
              {PAYMENT_FILTER_LABEL[p]}
            </option>
          ))}
        </select>
      </label>
      <label className="text-xs font-medium text-grafite/70">
        Ordenar por
        <select name="ordem" defaultValue={query.sort} className={FIELD}>
          {CART_SORTS.map((s) => (
            <option key={s} value={s}>
              {SORT_LABEL[s]}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-end gap-2">
        <button
          type="submit"
          className="min-h-10 flex-1 rounded-full bg-vinho px-4 text-sm font-medium text-creme shadow-sm hover:bg-vinho/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vinho"
        >
          Filtrar
        </button>
        {filtered ? (
          <Link
            href="/admin/cartinhas"
            prefetch={false}
            className="inline-flex min-h-10 items-center rounded-full border border-rosa/40 px-4 text-sm text-grafite/75 hover:border-vinho/40 hover:text-vinho"
          >
            Limpar
          </Link>
        ) : null}
      </div>
    </form>
  );
}
