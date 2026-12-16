import Link from "next/link";
import { cartListHref, type CartListQuery } from "@/server/admin/carts/query";
import { formatCount } from "@/components/admin/dashboard/format";

const LINK =
  "inline-flex min-h-10 items-center rounded-full border border-rosa/40 bg-white px-4 text-sm text-grafite/80 hover:border-vinho/40 hover:text-vinho";
const DISABLED = "inline-flex min-h-10 items-center rounded-full border border-rosa/20 px-4 text-sm text-grafite/35";

export function Pagination({
  query,
  page,
  pageCount,
  total,
}: {
  query: CartListQuery;
  page: number;
  pageCount: number;
  total: number;
}) {
  return (
    <nav aria-label="Paginação" className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-grafite/65">
        {formatCount(total)} {total === 1 ? "cartinha" : "cartinhas"} · página {formatCount(page)} de{" "}
        {formatCount(pageCount)}
      </p>
      <div className="flex gap-2">
        {page > 1 ? (
          <Link href={cartListHref(query, { page: page - 1 })} prefetch={false} rel="prev" className={LINK}>
            ← Anterior
          </Link>
        ) : (
          <span aria-disabled="true" className={DISABLED}>
            ← Anterior
          </span>
        )}
        {page < pageCount ? (
          <Link href={cartListHref(query, { page: page + 1 })} prefetch={false} rel="next" className={LINK}>
            Próxima →
          </Link>
        ) : (
          <span aria-disabled="true" className={DISABLED}>
            Próxima →
          </span>
        )}
      </div>
    </nav>
  );
}
