import { describe, it, expect } from "vitest";
import { centsToReaisInput, parseReaisToCents, planPriceProblem } from "@/lib/planPrice";
import { PLAN_PRICE_MAX_CENTS, PLAN_PRICE_MIN_CENTS } from "@/config/plans";

describe("parseReaisToCents — texto do painel em centavos, sem ponto flutuante", () => {
  it.each([
    ["24,90", 2490],
    ["24.90", 2490],
    ["24", 2400],
    ["24,9", 2490],
    ["24,09", 2409],
    ["R$ 24,90", 2490],
    ["r$24,90", 2490],
    ["  18,90  ", 1890],
    ["R$ 18,90", 1890],
    ["0,10", 10],
    // 0,1 + 0,2 em ponto flutuante dá 0,30000000000000004; aqui não há conta em float.
    ["0,30", 30],
    ["19,99", 1999],
    ["500,00", 50_000],
  ])("%s → %i", (input, cents) => {
    expect(parseReaisToCents(input)).toBe(cents);
  });

  it.each([
    "",
    "   ",
    "abc",
    "24,905", // mais de duas casas
    "24,",
    ",90",
    "-24,90",
    "+24,90",
    "1.234,56", // separador de milhar é ambíguo
    "24 90",
    "24,90,1",
    "1e3",
    "Infinity",
    "NaN",
    "9999999",
  ])("recusa %j", (input) => {
    expect(parseReaisToCents(input)).toBeNull();
  });
});

describe("centsToReaisInput", () => {
  it("formata para o campo do painel", () => {
    expect(centsToReaisInput(2490)).toBe("24,90");
    expect(centsToReaisInput(500)).toBe("5,00");
    expect(centsToReaisInput(1999)).toBe("19,99");
  });
});

describe("planPriceProblem — validação revalidada no servidor", () => {
  it("aceita os limites exatos e valores no meio", () => {
    expect(planPriceProblem(PLAN_PRICE_MIN_CENTS)).toBeNull();
    expect(planPriceProblem(PLAN_PRICE_MAX_CENTS)).toBeNull();
    expect(planPriceProblem(2490)).toBeNull();
  });

  it.each([
    ["zero", 0],
    ["negativo", -1890],
    ["abaixo do mínimo", PLAN_PRICE_MIN_CENTS - 1],
    ["acima do máximo", PLAN_PRICE_MAX_CENTS + 1],
  ])("recusa %s", (_label, cents) => {
    expect(planPriceProblem(cents)).toMatch(/entre/);
  });

  it.each([
    ["fração de centavo", 2490.5],
    ["reais em vez de centavos (float)", 24.9],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["inteiro inseguro", Number.MAX_SAFE_INTEGER + 2],
    ["texto", "2490"],
    ["null", null],
    ["undefined", undefined],
  ])("recusa %s", (_label, value) => {
    expect(planPriceProblem(value)).toMatch(/duas casas/);
  });
});
