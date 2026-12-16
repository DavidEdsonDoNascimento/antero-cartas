import { describe, it, expect } from "vitest";
import { getPlan, formatBRL, plans, PLAN_PRICE_MIN_CENTS, PLAN_PRICE_MAX_CENTS } from "@/config/plans";

describe("getPlan", () => {
  it("retorna o plano correto para LIMITED e PERMANENT", () => {
    expect(getPlan("LIMITED").name).toBe("Essencial");
    expect(getPlan("PERMANENT").name).toBe("Para Sempre");
  });

  it("o catálogo não carrega preço: ele é do servidor (docs/0013)", () => {
    for (const plan of plans) {
      expect(plan).not.toHaveProperty("priceCents");
      expect(JSON.stringify(plan)).not.toMatch(/price/i);
    }
  });

  it("limites do preço cadastrável são centavos inteiros e coerentes", () => {
    expect(Number.isInteger(PLAN_PRICE_MIN_CENTS)).toBe(true);
    expect(Number.isInteger(PLAN_PRICE_MAX_CENTS)).toBe(true);
    expect(PLAN_PRICE_MIN_CENTS).toBeGreaterThan(0);
    expect(PLAN_PRICE_MAX_CENTS).toBeGreaterThan(PLAN_PRICE_MIN_CENTS);
  });
});

describe("formatBRL", () => {
  it("formata centavos como moeda brasileira", () => {
    expect(formatBRL(1890)).toBe(
      (1890 / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
    );
    expect(formatBRL(1890)).toContain("18,90");
  });
});
