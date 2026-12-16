/**
 * Rota de alteração de preço com o serviço simulado (sem banco): sessão,
 * CSRF, JSON estrito e o que chega ao serviço. O fluxo real (transação,
 * versões, concorrência e auditoria) está em
 * `planPricing.isolated.integration.test.ts`.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { ApiError } from "@/server/errors";

vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/server/admin/planPrices", () => ({ changePlanPrice: vi.fn() }));
vi.mock("@/server/admin/guard", () => ({ requireAdminApi: vi.fn() }));

const SITE = "https://cartas.anterosistemas.com.br";
const SAME_ORIGIN = { origin: SITE, "sec-fetch-site": "same-origin" };

const { changePlanPrice } = await import("@/server/admin/planPrices");
const { requireAdminApi } = await import("@/server/admin/guard");
const route = await import("./route");

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

const SESSION = { id: "sess_abc123", createdAt: new Date(), expiresAt: new Date(), idleExpiresAt: new Date() };
const VALID = { planType: "LIMITED", amountCents: 2490, expectedVersion: 0 };

function post(body: unknown, headers: Record<string, string> = { ...SAME_ORIGIN, "content-type": "application/json" }) {
  return route.POST(
    new Request(`${SITE}/api/admin/plan-prices`, {
      method: "POST",
      headers,
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

function created() {
  return {
    kind: "created" as const,
    previous: {} as never,
    current: {
      planType: "LIMITED" as const,
      amountCents: 2490,
      currency: "BRL" as const,
      version: 1,
      priceId: "price_1",
      source: "database" as const,
      effectiveSince: new Date(),
    },
  };
}

describe("POST /api/admin/plan-prices", () => {
  it("sem sessão: 401 e o serviço nunca é chamado", async () => {
    vi.mocked(requireAdminApi).mockRejectedValue(new ApiError("unauthorized", "Sessão administrativa inválida ou expirada."));
    const res = await post(VALID);
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(changePlanPrice).not.toHaveBeenCalled();
  });

  it("origem de outro site (CSRF): 403 antes de olhar a sessão", async () => {
    const res = await post(VALID, { origin: "https://evil.example", "content-type": "application/json" });
    expect(res.status).toBe(403);
    expect(requireAdminApi).not.toHaveBeenCalled();
    expect(changePlanPrice).not.toHaveBeenCalled();
  });

  it("sem Origin: 403", async () => {
    const res = await post(VALID, { "content-type": "application/json" });
    expect(res.status).toBe(403);
    expect(changePlanPrice).not.toHaveBeenCalled();
  });

  it("Sec-Fetch-Site cross-site: 403", async () => {
    const res = await post(VALID, { origin: SITE, "sec-fetch-site": "cross-site", "content-type": "application/json" });
    expect(res.status).toBe(403);
  });

  it("corpo de formulário (não JSON): 400 — um site alheio não produz JSON sem CORS", async () => {
    const res = await post("planType=LIMITED&amountCents=1", {
      ...SAME_ORIGIN,
      "content-type": "application/x-www-form-urlencoded",
    });
    expect(res.status).toBe(400);
    expect(changePlanPrice).not.toHaveBeenCalled();
  });

  it.each([
    ["moeda", { ...VALID, currency: "USD" }],
    ["id da versão", { ...VALID, id: "forjado" }],
    ["versão nova", { ...VALID, version: 99 }],
    ["sessão", { ...VALID, sessionId: "outra" }],
    ["data", { ...VALID, createdAt: "2020-01-01" }],
  ])("campo não permitido (%s): 400 e nada é gravado", async (_label, body) => {
    vi.mocked(requireAdminApi).mockResolvedValue(SESSION);
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(changePlanPrice).not.toHaveBeenCalled();
  });

  it.each([
    ["valor em reais (float)", { ...VALID, amountCents: 24.9 }],
    ["valor em texto", { ...VALID, amountCents: "2490" }],
    ["plano inexistente", { ...VALID, planType: "VIP" }],
    ["versão negativa", { ...VALID, expectedVersion: -1 }],
    ["sem versão", { planType: "LIMITED", amountCents: 2490 }],
  ])("forma inválida (%s): 400", async (_label, body) => {
    vi.mocked(requireAdminApi).mockResolvedValue(SESSION);
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(changePlanPrice).not.toHaveBeenCalled();
  });

  it("válido: a sessão vem do cookie validado, nunca do corpo", async () => {
    vi.mocked(requireAdminApi).mockResolvedValue(SESSION);
    vi.mocked(changePlanPrice).mockResolvedValue(created());
    const res = await post(VALID);
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(changePlanPrice).toHaveBeenCalledWith({ ...VALID, sessionId: "sess_abc123" });
    expect(await res.json()).toEqual({
      ok: true,
      alreadyApplied: false,
      price: { planType: "LIMITED", amountCents: 2490, version: 1 },
    });
  });

  it("retry da mesma alteração: 200 com alreadyApplied", async () => {
    vi.mocked(requireAdminApi).mockResolvedValue(SESSION);
    vi.mocked(changePlanPrice).mockResolvedValue({ kind: "already_applied", current: created().current });
    const res = await post(VALID);
    expect(res.status).toBe(200);
    expect((await res.json()).alreadyApplied).toBe(true);
  });

  it("erros do serviço mantêm o código (409 conflito, 400 limite)", async () => {
    vi.mocked(requireAdminApi).mockResolvedValue(SESSION);
    vi.mocked(changePlanPrice).mockRejectedValueOnce(new ApiError("conflict", "alterado em outra aba"));
    expect((await post(VALID)).status).toBe(409);
    vi.mocked(changePlanPrice).mockRejectedValueOnce(new ApiError("invalid", "fora dos limites"));
    expect((await post({ ...VALID, amountCents: 0 })).status).toBe(400);
  });

  it("modo de manutenção bloqueia a alteração", async () => {
    vi.stubEnv("MAINTENANCE_MODE", "true");
    vi.mocked(requireAdminApi).mockResolvedValue(SESSION);
    const res = await post(VALID);
    expect(res.status).toBe(503);
    expect(changePlanPrice).not.toHaveBeenCalled();
  });
});
