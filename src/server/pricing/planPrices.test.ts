/**
 * Preço vigente sem banco: fallback da configuração, leitura da versão mais
 * recente e o que vai (e não vai) para as telas públicas. O comportamento com
 * PostgreSQL real está em `planPricing.isolated.integration.test.ts`.
 */
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: {} }));

const { configuredPlanPriceCents, getCurrentPlanPrice, getCurrentPlanPrices, toPublicPlanPrices } = await import(
  "@/server/pricing/planPrices"
);

afterEach(() => vi.unstubAllEnvs());

type FakeRow = { id: string; planType: string; amountCents: number; currency: string; version: number; createdAt: Date };

function fakeDb(rows: FakeRow[]) {
  const findFirst = vi.fn(async ({ where }: { where: { planType: string } }) => {
    const mine = rows.filter((r) => r.planType === where.planType).sort((a, b) => b.version - a.version);
    return mine[0] ?? null;
  });
  return { db: { planPrice: { findFirst } } as never, findFirst };
}

describe("configuredPlanPriceCents — fallback (mesma regra de cobrança de antes)", () => {
  it("usa PLAN_*_PRICE do runtime antes de NEXT_PUBLIC_PLAN_*_PRICE", () => {
    vi.stubEnv("PLAN_LIMITED_PRICE", "2190");
    vi.stubEnv("NEXT_PUBLIC_PLAN_LIMITED_PRICE", "1990");
    vi.stubEnv("PLAN_PERMANENT_PRICE", "5190");
    expect(configuredPlanPriceCents("LIMITED")).toBe(2190);
    expect(configuredPlanPriceCents("PERMANENT")).toBe(5190);
  });

  it("cai para NEXT_PUBLIC_ e, por fim, para o valor do código", () => {
    vi.stubEnv("PLAN_LIMITED_PRICE", undefined as unknown as string);
    vi.stubEnv("NEXT_PUBLIC_PLAN_LIMITED_PRICE", "1990");
    vi.stubEnv("PLAN_PERMANENT_PRICE", undefined as unknown as string);
    vi.stubEnv("NEXT_PUBLIC_PLAN_PERMANENT_PRICE", undefined as unknown as string);
    expect(configuredPlanPriceCents("LIMITED")).toBe(1990);
    expect(configuredPlanPriceCents("PERMANENT")).toBe(4890);
  });

  it("valor inválido na variável cai no valor do código", () => {
    vi.stubEnv("PLAN_LIMITED_PRICE", "abc");
    expect(configuredPlanPriceCents("LIMITED")).toBe(1890);
    vi.stubEnv("PLAN_LIMITED_PRICE", "-10");
    expect(configuredPlanPriceCents("LIMITED")).toBe(1890);
  });
});

describe("getCurrentPlanPrice", () => {
  it("sem versão cadastrada: preço da configuração, versão 0, sem id", async () => {
    vi.stubEnv("PLAN_LIMITED_PRICE", "1890");
    const { db } = fakeDb([]);
    expect(await getCurrentPlanPrice("LIMITED", db)).toEqual({
      planType: "LIMITED",
      amountCents: 1890,
      currency: "BRL",
      version: 0,
      priceId: null,
      source: "config",
      effectiveSince: null,
    });
  });

  it("com versões: a de maior número manda, e a configuração deixa de valer", async () => {
    vi.stubEnv("PLAN_LIMITED_PRICE", "1890");
    const at = new Date("2026-12-16T12:00:00Z");
    const { db, findFirst } = fakeDb([
      { id: "p1", planType: "LIMITED", amountCents: 1990, currency: "BRL", version: 1, createdAt: at },
      { id: "p2", planType: "LIMITED", amountCents: 2490, currency: "BRL", version: 2, createdAt: at },
    ]);
    const price = await getCurrentPlanPrice("LIMITED", db);
    expect(price).toMatchObject({ amountCents: 2490, version: 2, priceId: "p2", source: "database" });
    expect(findFirst).toHaveBeenCalledWith({ where: { planType: "LIMITED" }, orderBy: { version: "desc" } });
  });

  it("cada plano é independente", async () => {
    vi.stubEnv("PLAN_PERMANENT_PRICE", "4890");
    const { db } = fakeDb([
      { id: "p1", planType: "LIMITED", amountCents: 2490, currency: "BRL", version: 1, createdAt: new Date() },
    ]);
    const prices = await getCurrentPlanPrices(db);
    expect(prices.LIMITED).toMatchObject({ amountCents: 2490, source: "database" });
    expect(prices.PERMANENT).toMatchObject({ amountCents: 4890, source: "config", version: 0 });
  });

  it("moeda diferente de BRL nunca vira cobrança", async () => {
    const { db } = fakeDb([
      { id: "px", planType: "LIMITED", amountCents: 2490, currency: "USD", version: 1, createdAt: new Date() },
    ]);
    await expect(getCurrentPlanPrice("LIMITED", db)).rejects.toThrow(/Moeda inesperada/);
  });
});

describe("toPublicPlanPrices — só o necessário para exibir", () => {
  it("não expõe versão, id, origem nem datas", async () => {
    const { db } = fakeDb([
      { id: "secret_id", planType: "LIMITED", amountCents: 2490, currency: "BRL", version: 7, createdAt: new Date() },
    ]);
    const pub = toPublicPlanPrices(await getCurrentPlanPrices(db));
    expect(Object.keys(pub.LIMITED).sort()).toEqual(["amountCents", "currency", "type"]);
    expect(JSON.stringify(pub)).not.toMatch(/secret_id|version|source|effective/);
    expect(pub.LIMITED).toEqual({ type: "LIMITED", amountCents: 2490, currency: "BRL" });
  });
});
