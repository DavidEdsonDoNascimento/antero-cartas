/**
 * Parâmetros da listagem `/admin/cartinhas` (etapa 4, docs/0014). Puro: lê a
 * query string, normaliza e devolve só valores conhecidos. Qualquer valor
 * inválido cai no padrão — a URL é digitável e nunca pode quebrar a página.
 */

export const CART_PAGE_SIZE = 20;
/** Busca maior que isso é cortada (ninguém cola um texto desse tamanho para achar uma cartinha). */
export const SEARCH_MAX = 200;
/** Abaixo disso a busca textual não roda (só a busca exata por identificador). */
export const SEARCH_TEXT_MIN = 2;

export const CART_STATE_FILTERS = ["all", "draft", "awaiting_payment", "published", "expired", "suspended"] as const;
export type CartStateFilter = (typeof CART_STATE_FILTERS)[number];

export const PAYMENT_FILTERS = ["all", "none", "pending", "paid", "reversed", "unpaid"] as const;
export type PaymentFilter = (typeof PAYMENT_FILTERS)[number];

export const CART_SORTS = ["created_desc", "created_asc", "updated_desc"] as const;
export type CartSort = (typeof CART_SORTS)[number];

export const STATE_FILTER_LABEL: Record<CartStateFilter, string> = {
  all: "Todas",
  draft: "Rascunhos",
  awaiting_payment: "Aguardando pagamento",
  published: "Publicadas no prazo",
  expired: "Expiradas",
  suspended: "Acesso suspenso (estorno)",
};

export const PAYMENT_FILTER_LABEL: Record<PaymentFilter, string> = {
  all: "Qualquer situação",
  none: "Sem pedido",
  pending: "Pagamento pendente",
  paid: "Pago",
  reversed: "Reembolsado ou chargeback",
  unpaid: "Recusado, expirado ou cancelado",
};

export const SORT_LABEL: Record<CartSort, string> = {
  created_desc: "Criadas mais recentes",
  created_asc: "Criadas mais antigas",
  updated_desc: "Atualizadas mais recentes",
};

export interface CartListQuery {
  q: string;
  state: CartStateFilter;
  payment: PaymentFilter;
  sort: CartSort;
  /** 1, 2, 3… */
  page: number;
}

type RawParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function pick<T extends string>(allowed: readonly T[], value: string, fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function parseCartListQuery(params: RawParams): CartListQuery {
  const q = first(params.q).replace(/\s+/g, " ").trim().slice(0, SEARCH_MAX);
  const pageNumber = Number.parseInt(first(params.pagina), 10);
  return {
    q,
    state: pick(CART_STATE_FILTERS, first(params.situacao), "all"),
    payment: pick(PAYMENT_FILTERS, first(params.pagamento), "all"),
    sort: pick(CART_SORTS, first(params.ordem), "created_desc"),
    page: Number.isSafeInteger(pageNumber) && pageNumber >= 1 && pageNumber <= 100_000 ? pageNumber : 1,
  };
}

/** Monta o link da listagem preservando os filtros; omite o que está no padrão. */
export function cartListHref(query: CartListQuery, overrides: Partial<CartListQuery> = {}): string {
  const next = { ...query, ...overrides };
  const params = new URLSearchParams();
  if (next.q) params.set("q", next.q);
  if (next.state !== "all") params.set("situacao", next.state);
  if (next.payment !== "all") params.set("pagamento", next.payment);
  if (next.sort !== "created_desc") params.set("ordem", next.sort);
  if (next.page > 1) params.set("pagina", String(next.page));
  const qs = params.toString();
  return qs ? `/admin/cartinhas?${qs}` : "/admin/cartinhas";
}

// --- Interpretação da busca ---------------------------------------------------

/** Identificadores do sistema: id (cuid), slug e publicId (base64url), ids de pedido. */
const TOKEN_RE = /^[A-Za-z0-9_-]{6,128}$/;

/**
 * Rotas que carregam um identificador: colar a URL inteira encontra a cartinha.
 * `cart` = id da cartinha; `order` = id do pedido.
 */
const URL_ROUTES: ReadonlyArray<{ re: RegExp; field: "slug" | "publicId" | "order" | "cart" }> = [
  { re: /^\/c\/([^/]+)\/?$/, field: "slug" },
  { re: /^\/presente\/([^/]+)(?:\/foto)?\/?$/, field: "publicId" },
  { re: /^\/pedido\/([^/]+)(?:\/sucesso)?\/?$/, field: "order" },
  { re: /^\/checkout\/([^/]+)\/?$/, field: "cart" },
  { re: /^\/admin\/cartinhas\/([^/]+)\/?$/, field: "cart" },
];

export type CartSearch =
  | { kind: "none" }
  /** URL reconhecida: só a busca exata no campo correspondente. */
  | { kind: "url"; field: "slug" | "publicId" | "order" | "cart"; value: string }
  /**
   * Texto livre. `token` (quando o termo tem cara de identificador) também é
   * procurado EXATAMENTE em id, slug, publicId, id do pedido e id do pagamento
   * no Mercado Pago; `text` é procurado por trecho em título, destinatário,
   * remetente, nome e e-mail do comprador.
   */
  | { kind: "text"; text: string | null; token: string | null };

function pathFrom(input: string): string | null {
  if (input.startsWith("/")) return input.split(/[?#]/)[0];
  if (!/^https?:\/\//i.test(input) && !/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(input)) return null;
  try {
    return new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`).pathname;
  } catch {
    return null;
  }
}

export function interpretSearch(q: string): CartSearch {
  const term = q.trim();
  if (!term) return { kind: "none" };

  const path = pathFrom(term);
  if (path) {
    for (const route of URL_ROUTES) {
      const m = route.re.exec(path);
      if (m && TOKEN_RE.test(m[1])) return { kind: "url", field: route.field, value: m[1] };
    }
  }

  return {
    kind: "text",
    text: term.length >= SEARCH_TEXT_MIN ? term : null,
    token: TOKEN_RE.test(term) ? term : null,
  };
}
