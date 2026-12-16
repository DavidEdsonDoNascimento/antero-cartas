/**
 * Rotas de sessão do painel com o serviço simulado (sem banco): CSRF,
 * validação, respostas que não revelam qual campo estava errado, cookies
 * HttpOnly e nenhum dado sem sessão. O fluxo real está em `adminAuth.integration.test.ts`.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { ApiError } from "@/server/errors";

vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/server/admin/login", () => ({
  loginAdmin: vi.fn(),
  logoutAdmin: vi.fn(),
  revokeAllAdminSessionsAudited: vi.fn(),
}));
vi.mock("@/server/admin/guard", () => ({ requireAdminApi: vi.fn() }));

const SITE = "https://cartas.anterosistemas.com.br";
const SAME_ORIGIN = { origin: SITE, "sec-fetch-site": "same-origin" };

const { loginAdmin, logoutAdmin, revokeAllAdminSessionsAudited } = await import("@/server/admin/login");
const { requireAdminApi } = await import("@/server/admin/guard");
const sessionRoute = await import("./route");
const sessionsRoute = await import("../sessions/route");

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

function login(body: unknown, headers: Record<string, string> = SAME_ORIGIN) {
  return sessionRoute.POST(
    new Request(`${SITE}/api/admin/session`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
}

function del(route: { DELETE: (req: Request) => Promise<Response> }, path: string, headers: Record<string, string> = SAME_ORIGIN) {
  return route.DELETE(new Request(`${SITE}${path}`, { method: "DELETE", headers }));
}

const unauthorized = () => new ApiError("unauthorized", "Sessão administrativa inválida ou expirada.");

describe("POST /api/admin/session (login)", () => {
  it("login correto: 200, cookie HttpOnly/Strict e o token NUNCA no corpo", async () => {
    vi.mocked(loginAdmin).mockResolvedValue({
      ok: true,
      token: "T".repeat(43),
      sessionId: "s1",
      expiresAt: new Date(Date.now() + 3600_000),
    });
    const res = await login({ email: " Admin@Exemplo.test ", password: "senha" });

    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain("T".repeat(43));
    const cookies = res.headers.getSetCookie();
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toContain(`antero_admin=${"T".repeat(43)}`);
    expect(cookies[0]).toContain("HttpOnly");
    expect(cookies[0]).toContain("SameSite=Strict");
    expect(cookies[0]).toContain("Path=/");
    expect(res.headers.get("cache-control")).toBe("no-store");
    // Espaços nas pontas do e-mail são removidos antes de chegar ao serviço.
    expect(vi.mocked(loginAdmin).mock.calls[0][0]).toEqual({
      email: "Admin@Exemplo.test",
      password: "senha",
      ip: null,
    });
  });

  it("e-mail errado e senha errada recebem exatamente a mesma resposta", async () => {
    vi.mocked(loginAdmin).mockResolvedValue({ ok: false, reason: "invalid" });
    const a = await login({ email: "admin@exemplo.test", password: "errada" });
    const b = await login({ email: "outro@exemplo.test", password: "certa" });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(await a.json()).toEqual(await b.json());
    expect(a.headers.get("set-cookie")).toBeNull();
  });

  it("muitas tentativas: 429", async () => {
    vi.mocked(loginAdmin).mockResolvedValue({ ok: false, reason: "blocked" });
    const res = await login({ email: "a@b.co", password: "x" });
    expect(res.status).toBe(429);
  });

  it("admin não configurado: 503, sem cookie", async () => {
    vi.mocked(loginAdmin).mockResolvedValue({ ok: false, reason: "unconfigured" });
    const res = await login({ email: "a@b.co", password: "x" });
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("admin_disabled");
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it.each([
    ["sem e-mail", { password: "x" }],
    ["sem senha", { email: "a@b.co" }],
    ["senha vazia", { email: "a@b.co", password: "" }],
    ["e-mail enorme", { email: `${"a".repeat(250)}@b.co`, password: "x" }],
    ["campo extra", { email: "a@b.co", password: "x", admin: true }],
    ["código TOTP antigo", { email: "a@b.co", password: "x", code: "123456" }],
    ["senha enorme", { email: "a@b.co", password: "x".repeat(1025) }],
  ])("corpo inválido (%s): 400 sem chamar o serviço", async (_label, body) => {
    const res = await login(body);
    expect(res.status).toBe(400);
    expect(loginAdmin).not.toHaveBeenCalled();
  });

  it("CSRF: outra origem, sem Origin ou formulário de outro site são recusados antes do serviço", async () => {
    expect((await login({ email: "a@b.co", password: "x" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await login({ email: "a@b.co", password: "x" }, {})).status).toBe(403);
    expect(
      (await login({ email: "a@b.co", password: "x" }, { origin: SITE, "sec-fetch-site": "cross-site" })).status,
    ).toBe(403);
    const form = await sessionRoute.POST(
      new Request(`${SITE}/api/admin/session`, {
        method: "POST",
        headers: { origin: SITE, "content-type": "application/x-www-form-urlencoded" },
        body: "email=a%40b.co&password=x",
      }),
    );
    expect(form.status).toBe(400);
    expect(loginAdmin).not.toHaveBeenCalled();
  });

  it("manutenção: 503 antes de qualquer verificação", async () => {
    vi.stubEnv("MAINTENANCE_MODE", "true");
    const res = await login({ email: "a@b.co", password: "x" });
    expect(res.status).toBe(503);
    expect(loginAdmin).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/admin/session (logout)", () => {
  it("sem sessão válida: 401 sem dado nenhum e nada é revogado", async () => {
    vi.mocked(requireAdminApi).mockRejectedValue(unauthorized());
    const res = await del(sessionRoute, "/api/admin/session");
    expect(res.status).toBe(401);
    expect(Object.keys(await res.json())).toEqual(["error"]);
    expect(logoutAdmin).not.toHaveBeenCalled();
  });

  it("com sessão: revoga no banco e apaga o cookie", async () => {
    vi.mocked(requireAdminApi).mockResolvedValue({
      id: "s1",
      createdAt: new Date(),
      expiresAt: new Date(),
      idleExpiresAt: new Date(),
    });
    const res = await del(sessionRoute, "/api/admin/session");
    expect(res.status).toBe(200);
    expect(logoutAdmin).toHaveBeenCalledWith("s1");
    expect(res.headers.get("set-cookie")).toMatch(/^antero_admin=; Path=\/; Max-Age=0/);
  });

  it("CSRF: logout de outra origem é recusado antes de olhar a sessão", async () => {
    const res = await del(sessionRoute, "/api/admin/session", { origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect(requireAdminApi).not.toHaveBeenCalled();
    expect(logoutAdmin).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/admin/sessions (encerrar todas)", () => {
  it("sem sessão válida: 401 e nada é revogado", async () => {
    vi.mocked(requireAdminApi).mockRejectedValue(unauthorized());
    const res = await del(sessionsRoute, "/api/admin/sessions");
    expect(res.status).toBe(401);
    expect(revokeAllAdminSessionsAudited).not.toHaveBeenCalled();
  });

  it("CSRF: outra origem é recusada", async () => {
    const res = await del(sessionsRoute, "/api/admin/sessions", { origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect(revokeAllAdminSessionsAudited).not.toHaveBeenCalled();
  });

  it("com sessão: encerra todas e apaga o cookie", async () => {
    vi.mocked(requireAdminApi).mockResolvedValue({
      id: "s1",
      createdAt: new Date(),
      expiresAt: new Date(),
      idleExpiresAt: new Date(),
    });
    vi.mocked(revokeAllAdminSessionsAudited).mockResolvedValue(3);
    const res = await del(sessionsRoute, "/api/admin/sessions");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, revoked: 3 });
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0");
  });
});
