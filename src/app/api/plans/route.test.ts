import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/server/pricing/planPrices", () => ({
  getPublicPlanPrices: vi.fn(async () => ({
    LIMITED: { type: "LIMITED", amountCents: 2490, currency: "BRL" },
    PERMANENT: { type: "PERMANENT", amountCents: 5990, currency: "BRL" },
  })),
}));

const { GET } = await import("./route");
const { getPublicPlanPrices } = await import("@/server/pricing/planPrices");

describe("GET /api/plans — preço vigente público, somente leitura", () => {
  it("devolve só plano, valor e moeda, sem cache", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      plans: {
        LIMITED: { type: "LIMITED", amountCents: 2490, currency: "BRL" },
        PERMANENT: { type: "PERMANENT", amountCents: 5990, currency: "BRL" },
      },
    });
  });

  it("falha do banco vira erro genérico, sem detalhes internos", async () => {
    vi.mocked(getPublicPlanPrices).mockRejectedValueOnce(new Error("connection refused at 10.0.0.5"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET();
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("10.0.0.5");
  });
});
