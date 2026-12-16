import { describe, it, expect } from "vitest";
import { cartListHref, interpretSearch, parseCartListQuery, SEARCH_MAX } from "./query";

describe("parseCartListQuery", () => {
  it("padrões quando a URL não traz nada", () => {
    expect(parseCartListQuery({})).toEqual({ q: "", state: "all", payment: "all", sort: "created_desc", page: 1 });
  });

  it("aceita só valores conhecidos; o resto cai no padrão", () => {
    expect(
      parseCartListQuery({ situacao: "published", pagamento: "reversed", ordem: "updated_desc", pagina: "3" }),
    ).toMatchObject({ state: "published", payment: "reversed", sort: "updated_desc", page: 3 });
    expect(
      parseCartListQuery({ situacao: "DROP TABLE", pagamento: "x", ordem: "id", pagina: "-1" }),
    ).toMatchObject({ state: "all", payment: "all", sort: "created_desc", page: 1 });
    expect(parseCartListQuery({ pagina: "1e9" }).page).toBe(1);
    expect(parseCartListQuery({ pagina: "abc" }).page).toBe(1);
  });

  it("normaliza a busca: espaços, tamanho máximo e parâmetro repetido", () => {
    expect(parseCartListQuery({ q: "  Maria   Silva " }).q).toBe("Maria Silva");
    expect(parseCartListQuery({ q: "x".repeat(500) }).q).toHaveLength(SEARCH_MAX);
    expect(parseCartListQuery({ q: ["primeiro", "segundo"] }).q).toBe("primeiro");
  });
});

describe("cartListHref", () => {
  const base = parseCartListQuery({});
  it("omite o que está no padrão", () => {
    expect(cartListHref(base)).toBe("/admin/cartinhas");
    expect(cartListHref(base, { page: 1 })).toBe("/admin/cartinhas");
  });
  it("preserva filtros e codifica a busca", () => {
    const query = parseCartListQuery({ q: "ana & bia", situacao: "draft", pagamento: "none", ordem: "created_asc" });
    expect(cartListHref(query, { page: 2 })).toBe(
      "/admin/cartinhas?q=ana+%26+bia&situacao=draft&pagamento=none&ordem=created_asc&pagina=2",
    );
  });
});

describe("interpretSearch", () => {
  it("vazio", () => {
    expect(interpretSearch("  ")).toEqual({ kind: "none" });
  });

  it("URLs públicas e internas viram busca exata no campo certo", () => {
    expect(interpretSearch("https://cartas.exemplo.test/c/AbC_def-123456")).toEqual({
      kind: "url",
      field: "slug",
      value: "AbC_def-123456",
    });
    expect(interpretSearch("cartas.exemplo.test/presente/pub1234567/foto")).toMatchObject({ field: "publicId", value: "pub1234567" });
    expect(interpretSearch("https://x.test/pedido/ord1234567/sucesso?y=1")).toMatchObject({ field: "order", value: "ord1234567" });
    expect(interpretSearch("/checkout/cart123456#top")).toMatchObject({ field: "cart", value: "cart123456" });
    expect(interpretSearch("https://x.test/admin/cartinhas/cart123456")).toMatchObject({ field: "cart" });
  });

  it("URL de outra rota cai na busca textual", () => {
    expect(interpretSearch("https://x.test/termos")).toMatchObject({ kind: "text" });
  });

  it("texto livre: identificador também é procurado de forma exata", () => {
    expect(interpretSearch("cm1abcdef0001")).toEqual({ kind: "text", text: "cm1abcdef0001", token: "cm1abcdef0001" });
    expect(interpretSearch("maria@exemplo.test")).toEqual({ kind: "text", text: "maria@exemplo.test", token: null });
    expect(interpretSearch("Ana Paula")).toEqual({ kind: "text", text: "Ana Paula", token: null });
  });

  it("um caractere só: nenhuma busca textual", () => {
    expect(interpretSearch("a")).toEqual({ kind: "text", text: null, token: null });
  });
});
