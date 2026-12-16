/**
 * Testes de INTEGRAÇÃO da autenticação administrativa (banco real).
 *
 *   pnpm test:integration:pg17      (PostgreSQL 17 descartável)
 *
 * Login com senha + TOTP, limite de tentativas persistente, proteção contra
 * reutilização do código, sessões (válida, expirada, revogada, adulterada),
 * logout, "encerrar todas" e o fluxo HTTP completo das rotas. As credenciais
 * são geradas aqui, descartáveis — nunca as do ambiente.
 *
 * Limpa as tabelas AdminSession/AdminAuditLog a cada teste: nunca aponte
 * para um banco real.
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from "vitest";

const RUN = process.env.RUN_DB_TESTS === "true" && !!process.env.DATABASE_URL;
const DB_TIMEOUT = 60_000;

const SITE = "https://cartas.anterosistemas.com.br";
const PASSWORD = `frase-senha de teste ${randomUUID()}`;
/** Relógio fixo dos testes de serviço (o fluxo HTTP usa o relógio real). */
const T0 = Date.UTC(2030, 0, 15, 12, 0, 5);
const MIN = 60_000;

describe.skipIf(!RUN)("autenticação administrativa (integração)", { timeout: DB_TIMEOUT }, () => {
  let prisma: typeof import("@/lib/db").prisma;
  let login: typeof import("@/server/admin/login");
  let session: typeof import("@/server/admin/session");
  let totp: typeof import("@/server/admin/totp");
  let config: import("@/server/admin/config").AdminConfig;
  let env: { ADMIN_PASSWORD_HASH: string; ADMIN_TOTP_SECRET: string };

  /** Código válido no instante `ms`. */
  const codeAt = (ms: number) => totp.generateTotpCode(config.totpSecret, ms);

  beforeAll(async () => {
    if (process.env.APP_ENV === "production") throw new Error("integração do admin nunca roda com APP_ENV=production");
    ({ prisma } = await import("@/lib/db"));
    login = await import("@/server/admin/login");
    session = await import("@/server/admin/session");
    totp = await import("@/server/admin/totp");
    const { hashAdminPassword } = await import("@/server/admin/password");
    const { getAdminConfig } = await import("@/server/admin/config");
    env = {
      ADMIN_PASSWORD_HASH: await hashAdminPassword(PASSWORD, { log2N: 14, r: 8, p: 1 }),
      ADMIN_TOTP_SECRET: totp.generateTotpSecret(),
    };
    config = getAdminConfig(env)!;
  });

  beforeEach(async () => {
    await prisma.adminSession.deleteMany();
    await prisma.adminAuditLog.deleteMany();
    login.resetAdminLoginMemoryLimits();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    await prisma.adminSession.deleteMany();
    await prisma.adminAuditLog.deleteMany();
  });

  async function loginAt(ms: number, overrides: Partial<{ password: string; code: string; ip: string }> = {}) {
    return login.loginAdmin(
      { password: PASSWORD, code: codeAt(ms), ip: "203.0.113.10", ...overrides },
      new Date(ms),
      config,
    );
  }

  async function auditActions() {
    const rows = await prisma.adminAuditLog.findMany({ orderBy: { createdAt: "asc" } });
    return rows.map((r) => ({ action: r.action, reason: (r.metadata as { reason?: string } | null)?.reason }));
  }

  // --- 1. login correto ------------------------------------------------------

  it("login correto: cria sessão, guarda só o hash do token e audita sem dado sensível", async () => {
    const result = await loginAt(T0);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const row = await prisma.adminSession.findUniqueOrThrow({ where: { id: result.sessionId } });
    expect(row.tokenHash).toBe(session.hashSessionToken(result.token));
    expect(row.tokenHash).not.toContain(result.token);
    expect(row.expiresAt.getTime() - T0).toBe(session.SESSION_ABSOLUTE_MS);
    expect(row.credentialTag).toBe(config.credentialTag);

    const audit = await prisma.adminAuditLog.findMany();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "login_success", sessionId: result.sessionId });
    const dump = JSON.stringify(audit);
    for (const secret of [PASSWORD, result.token, codeAt(T0), "203.0.113.10", env.ADMIN_TOTP_SECRET]) {
      expect(dump).not.toContain(secret);
    }

    expect(await session.validateAdminSession(result.token, config, new Date(T0 + MIN))).toMatchObject({
      id: result.sessionId,
    });
  });

  // --- 2 e 3. senha ou TOTP inválidos -----------------------------------------

  it("senha inválida: recusa, sem sessão, auditada como invalid_password", async () => {
    const result = await loginAt(T0, { password: `${PASSWORD}!` });
    expect(result).toEqual({ ok: false, reason: "invalid" });
    expect(await prisma.adminSession.count()).toBe(0);
    expect(await auditActions()).toEqual([{ action: "login_failed", reason: "invalid_password" }]);
  });

  it("TOTP inválido: recusa com a mesma resposta, auditada como invalid_totp", async () => {
    const wrong = codeAt(T0) === "000000" ? "111111" : "000000";
    const result = await loginAt(T0, { code: wrong });
    expect(result).toEqual({ ok: false, reason: "invalid" });
    expect(await prisma.adminSession.count()).toBe(0);
    expect(await auditActions()).toEqual([{ action: "login_failed", reason: "invalid_totp" }]);
  });

  it("TOTP de fora da janela (código velho) é recusado", async () => {
    const stale = codeAt(T0 - 10 * MIN);
    if (stale === codeAt(T0) || stale === codeAt(T0 - 30_000) || stale === codeAt(T0 + 30_000)) return;
    expect(await loginAt(T0, { code: stale })).toEqual({ ok: false, reason: "invalid" });
  });

  // --- 4. reutilização do TOTP -----------------------------------------------

  it("o mesmo código não abre duas sessões", async () => {
    const code = codeAt(T0);
    expect((await loginAt(T0, { code })).ok).toBe(true);
    expect(await loginAt(T0 + 2_000, { code })).toEqual({ ok: false, reason: "invalid" });
    expect(await prisma.adminSession.count()).toBe(1);
    expect((await auditActions()).at(-1)).toEqual({ action: "login_failed", reason: "totp_reused" });
  });

  it("um código anterior (ainda na janela) não vale depois de um mais novo ter sido usado", async () => {
    // Relógio do celular 30 s adiantado: o código do passo seguinte é aceito…
    expect((await loginAt(T0, { code: codeAt(T0 + 30_000) })).ok).toBe(true);
    // …e o do passo atual, embora dentro da tolerância, já não vale mais.
    expect(await loginAt(T0 + 1_000, { code: codeAt(T0) })).toEqual({ ok: false, reason: "invalid" });
    expect((await auditActions()).at(-1)).toEqual({ action: "login_failed", reason: "totp_reused" });
    // O passo seguinte a esse volta a funcionar.
    expect((await loginAt(T0 + 60_000)).ok).toBe(true);
  });

  it("dois logins simultâneos com o mesmo código: só um passa", async () => {
    const code = codeAt(T0);
    const results = await Promise.all([loginAt(T0, { code }), loginAt(T0, { code }), loginAt(T0, { code })]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.adminSession.count()).toBe(1);
  });

  // --- 5. configuração ausente -----------------------------------------------

  it("sem configuração: recusa sem gravar nada", async () => {
    const result = await login.loginAdmin({ password: PASSWORD, code: codeAt(T0), ip: "x" }, new Date(T0), null);
    expect(result).toEqual({ ok: false, reason: "unconfigured" });
    expect(await prisma.adminAuditLog.count()).toBe(0);
    expect(await prisma.adminSession.count()).toBe(0);
  });

  // --- 6. tentativas repetidas -----------------------------------------------

  it("5 falhas do mesmo cliente bloqueiam até a senha certa; outro cliente segue livre; libera após 15 min", async () => {
    for (let i = 0; i < login.LOGIN_MAX_FAILURES_PER_CLIENT; i++) {
      expect((await loginAt(T0 + i * 1000, { password: "errada" })).ok).toBe(false);
    }
    const blocked = await loginAt(T0 + 10_000);
    expect(blocked).toEqual({ ok: false, reason: "blocked" });
    expect((await auditActions()).at(-1)).toEqual({ action: "login_blocked", reason: undefined });
    expect(await prisma.adminSession.count()).toBe(0);

    // Insistir durante o bloqueio não conta como falha (não estende o bloqueio).
    expect(await prisma.adminAuditLog.count({ where: { action: "login_failed" } })).toBe(5);

    expect((await loginAt(T0 + 11_000, { ip: "198.51.100.20", code: codeAt(T0 + 11_000) })).ok).toBe(true);

    const later = T0 + login.LOGIN_WINDOW_MS + 5_000;
    expect((await loginAt(later)).ok).toBe(true);
  });

  it("regressão: terceiros sem a senha NÃO conseguem trancar o administrador (muitas falhas de muitos IPs)", async () => {
    for (let i = 0; i < 40; i++) {
      const result = await loginAt(T0 + i * 1000, { password: "errada", ip: `192.0.2.${i + 1}` });
      expect(result).toEqual({ ok: false, reason: "invalid" });
    }
    expect((await loginAt(T0 + 50_000, { ip: "198.51.100.99" })).ok).toBe(true);
  });

  it("5 falhas com a senha CORRETA e código errado (de IPs diferentes) bloqueiam qualquer login e alertam", async () => {
    const alert = vi.spyOn(console, "error").mockImplementation(() => {});
    const wrong = (ms: number) => (codeAt(ms) === "000000" ? "111111" : "000000");
    for (let i = 0; i < login.LOGIN_MAX_PASSWORD_CONFIRMED_FAILURES; i++) {
      const ms = T0 + i * 1000;
      expect(await loginAt(ms, { code: wrong(ms), ip: `192.0.2.${i + 1}` })).toEqual({ ok: false, reason: "invalid" });
    }
    expect(alert).toHaveBeenCalledTimes(1);
    const message = alert.mock.calls[0].join(" ");
    expect(message).toContain("ALERTA");
    expect(message).not.toContain(PASSWORD);

    expect(await loginAt(T0 + 10_000, { ip: "198.51.100.99" })).toEqual({ ok: false, reason: "blocked" });
    expect((await loginAt(T0 + login.LOGIN_WINDOW_MS + 10_000, { ip: "198.51.100.99" })).ok).toBe(true);
    alert.mockRestore();
  });

  it("código reutilizado conta como falha com a senha correta", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const code = codeAt(T0);
    expect((await loginAt(T0, { code })).ok).toBe(true);
    for (let i = 0; i < login.LOGIN_MAX_PASSWORD_CONFIRMED_FAILURES; i++) {
      await loginAt(T0 + 1000 + i, { code, ip: `192.0.2.${i + 1}` });
    }
    expect(await loginAt(T0 + 60_000, { ip: "198.51.100.99" })).toEqual({ ok: false, reason: "blocked" });
    vi.mocked(console.error).mockRestore();
  });

  it("rajada do mesmo cliente é cortada em memória, sem gravar mais nada no banco", async () => {
    for (let i = 0; i < 25; i++) await loginAt(T0 + i, { password: "errada" });
    // 5 falhas + 5 registros de bloqueio; o resto parou no limitador em memória.
    expect(await prisma.adminAuditLog.count()).toBe(10);
  });

  it("o bloqueio vem do banco, não da memória: vale para outra instância do serviço", async () => {
    for (let i = 0; i < login.LOGIN_MAX_FAILURES_PER_CLIENT; i++) {
      await loginAt(T0 + i * 1000, { password: "errada" });
    }
    vi.resetModules();
    const fresh = await import("@/server/admin/login");
    const result = await fresh.loginAdmin(
      { password: PASSWORD, code: codeAt(T0 + 9_000), ip: "203.0.113.10" },
      new Date(T0 + 9_000),
      config,
    );
    expect(result).toEqual({ ok: false, reason: "blocked" });
  });

  // --- 7 a 10. sessões ---------------------------------------------------------

  async function openSession(ms = T0) {
    const result = await loginAt(ms);
    if (!result.ok) throw new Error("login de teste falhou");
    return result;
  }

  it("sessão válida enquanto houver atividade; a atividade adia a expiração por inatividade", async () => {
    const { token } = await openSession();
    expect(await session.validateAdminSession(token, config, new Date(T0 + 90 * MIN))).not.toBeNull();
    // Última atividade em +90 min: em +200 min (110 min parada) ainda vale.
    expect(await session.validateAdminSession(token, config, new Date(T0 + 200 * MIN))).not.toBeNull();
  });

  it("expira por inatividade (2 h sem uso)", async () => {
    const { token } = await openSession();
    expect(await session.validateAdminSession(token, config, new Date(T0 + session.SESSION_IDLE_MS))).toBeNull();
  });

  it("expira pelo tempo absoluto (12 h), mesmo em uso", async () => {
    const { token } = await openSession();
    for (let h = 1; h < 12; h++) {
      expect(await session.validateAdminSession(token, config, new Date(T0 + h * 60 * MIN))).not.toBeNull();
    }
    expect(await session.validateAdminSession(token, config, new Date(T0 + session.SESSION_ABSOLUTE_MS))).toBeNull();
  });

  it("sessão revogada não vale mais", async () => {
    const { token, sessionId } = await openSession();
    await session.revokeAdminSession(prisma, sessionId, "manual", new Date(T0 + MIN));
    expect(await session.validateAdminSession(token, config, new Date(T0 + 2 * MIN))).toBeNull();
  });

  it("trocar a senha ou o segredo TOTP no ambiente invalida as sessões abertas", async () => {
    const { token } = await openSession();
    const rotated = { ...config, credentialTag: "outra-impressao" };
    expect(await session.validateAdminSession(token, rotated, new Date(T0 + MIN))).toBeNull();
  });

  it("cookie adulterado, inventado ou malformado não vale", async () => {
    const { token } = await openSession();
    const flipped = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
    const at = new Date(T0 + MIN);
    expect(await session.validateAdminSession(flipped, config, at)).toBeNull();
    expect(await session.validateAdminSession(session.generateSessionToken(), config, at)).toBeNull();
    expect(await session.validateAdminSession(`${token}x`, config, at)).toBeNull();
    expect(await session.validateAdminSession("", config, at)).toBeNull();
    // O hash guardado, usado como cookie, também não abre a sessão.
    const row = await prisma.adminSession.findFirstOrThrow();
    expect(await session.validateAdminSession(row.tokenHash, config, at)).toBeNull();
  });

  // --- 11. logout e encerrar todas -------------------------------------------

  it("logout revoga a sessão e audita", async () => {
    const { token, sessionId } = await openSession();
    await login.logoutAdmin(sessionId, new Date(T0 + MIN));
    expect(await session.validateAdminSession(token, config, new Date(T0 + 2 * MIN))).toBeNull();
    const row = await prisma.adminSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(row.revokedReason).toBe("logout");
    expect((await auditActions()).at(-1)).toEqual({ action: "logout", reason: undefined });
  });

  it("encerrar todas revoga todas as sessões abertas", async () => {
    const a = await openSession(T0);
    const b = await openSession(T0 + 60_000);
    const count = await login.revokeAllAdminSessionsAudited(b.sessionId, new Date(T0 + 2 * MIN));
    expect(count).toBe(2);
    for (const token of [a.token, b.token]) {
      expect(await session.validateAdminSession(token, config, new Date(T0 + 3 * MIN))).toBeNull();
    }
    const audit = await prisma.adminAuditLog.findFirstOrThrow({ where: { action: "sessions_revoked" } });
    expect(audit.metadata).toEqual({ count: 2 });
  });

  // --- Fluxo HTTP completo (rotas reais, relógio real) -------------------------

  it("rotas: login → cookie → logout → cookie antigo vira 401", async () => {
    vi.stubEnv("ADMIN_PASSWORD_HASH", env.ADMIN_PASSWORD_HASH);
    vi.stubEnv("ADMIN_TOTP_SECRET", env.ADMIN_TOTP_SECRET);
    vi.stubEnv("APP_ENV", "local");
    vi.stubEnv("MAINTENANCE_MODE", "false");
    const sessionRoute = await import("@/app/api/admin/session/route");
    const headers = { origin: SITE, "sec-fetch-site": "same-origin" };

    const loginRes = await sessionRoute.POST(
      new Request(`${SITE}/api/admin/session`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json", "x-forwarded-for": "203.0.113.50" },
        body: JSON.stringify({ password: PASSWORD, code: codeAt(Date.now()) }),
      }),
    );
    expect(loginRes.status).toBe(200);
    expect(await loginRes.json()).toEqual({ ok: true });
    const setCookie = loginRes.headers.get("set-cookie")!;
    const cookie = setCookie.split(";")[0];
    expect(cookie).toMatch(/^antero_admin=[A-Za-z0-9_-]{43}$/);

    const logout = () =>
      sessionRoute.DELETE(new Request(`${SITE}/api/admin/session`, { method: "DELETE", headers: { ...headers, cookie } }));
    const first = await logout();
    expect(first.status).toBe(200);
    expect(first.headers.get("set-cookie")).toContain("Max-Age=0");

    const again = await logout();
    expect(again.status).toBe(401);
    expect(Object.keys(await again.json())).toEqual(["error"]);
  });

  it("rotas: sem configuração, o login responde 503 e nada é gravado", async () => {
    vi.stubEnv("ADMIN_PASSWORD_HASH", "");
    vi.stubEnv("ADMIN_TOTP_SECRET", "");
    const sessionRoute = await import("@/app/api/admin/session/route");
    const res = await sessionRoute.POST(
      new Request(`${SITE}/api/admin/session`, {
        method: "POST",
        headers: { origin: SITE, "content-type": "application/json" },
        body: JSON.stringify({ password: PASSWORD, code: "123456" }),
      }),
    );
    expect(res.status).toBe(503);
    expect(await prisma.adminAuditLog.count()).toBe(0);
  });
});
