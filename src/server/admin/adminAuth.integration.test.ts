/**
 * Testes de INTEGRAÇÃO da autenticação administrativa (banco real).
 *
 *   pnpm test:integration:pg17      (PostgreSQL 17 descartável)
 *
 * Login com e-mail + senha, limite de tentativas persistente, alerta de ataque
 * distribuído (sem bloqueio global), sessões (válida, expirada, revogada, adulterada, do esquema
 * anterior), logout, "encerrar todas" e o fluxo HTTP completo das rotas. As
 * credenciais são geradas aqui, descartáveis — nunca as do ambiente.
 *
 * Limpa as tabelas AdminSession/AdminAuditLog a cada teste: nunca aponte
 * para um banco real.
 */
import { createHash, randomUUID } from "node:crypto";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from "vitest";

const RUN = process.env.RUN_DB_TESTS === "true" && !!process.env.DATABASE_URL;
const DB_TIMEOUT = 60_000;

const SITE = "https://cartas.anterosistemas.com.br";
const EMAIL = "admin@exemplo.test";
const PASSWORD = `frase-senha de teste ${randomUUID()}`;
/** Relógio fixo dos testes de serviço (o fluxo HTTP usa o relógio real). */
const T0 = Date.UTC(2030, 0, 15, 12, 0, 5);
const MIN = 60_000;

describe.skipIf(!RUN)("autenticação administrativa (integração)", { timeout: DB_TIMEOUT }, () => {
  let prisma: typeof import("@/lib/db").prisma;
  let login: typeof import("@/server/admin/login");
  let session: typeof import("@/server/admin/session");
  let config: import("@/server/admin/config").AdminConfig;
  let env: { ADMIN_LOGIN_EMAIL: string; ADMIN_PASSWORD_HASH: string };

  beforeAll(async () => {
    if (process.env.APP_ENV === "production") throw new Error("integração do admin nunca roda com APP_ENV=production");
    ({ prisma } = await import("@/lib/db"));
    login = await import("@/server/admin/login");
    session = await import("@/server/admin/session");
    const { hashAdminPassword } = await import("@/server/admin/password");
    const { getAdminConfig } = await import("@/server/admin/config");
    env = {
      ADMIN_LOGIN_EMAIL: EMAIL,
      ADMIN_PASSWORD_HASH: await hashAdminPassword(PASSWORD, { log2N: 14, r: 8, p: 1 }),
    };
    config = getAdminConfig(env)!;
  });

  beforeEach(async () => {
    await prisma.adminSession.deleteMany();
    await prisma.adminAuditLog.deleteMany();
    login.resetAdminLoginMemoryLimits();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    await prisma.adminSession.deleteMany();
    await prisma.adminAuditLog.deleteMany();
  });

  type Overrides = Partial<{ email: string; password: string; ip: string }>;

  async function loginAt(ms: number, overrides: Overrides = {}) {
    return login.loginAdmin({ email: EMAIL, password: PASSWORD, ip: "203.0.113.10", ...overrides }, new Date(ms), config);
  }

  async function auditActions() {
    const rows = await prisma.adminAuditLog.findMany({ orderBy: { createdAt: "asc" } });
    return rows.map((r) => ({ action: r.action, reason: (r.metadata as { reason?: string } | null)?.reason }));
  }

  // --- login ------------------------------------------------------------------

  it("login correto: cria sessão, guarda só o hash do token e audita sem dado sensível", async () => {
    const result = await loginAt(T0);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const row = await prisma.adminSession.findUniqueOrThrow({ where: { id: result.sessionId } });
    expect(row.tokenHash).toBe(session.hashSessionToken(result.token));
    expect(row.tokenHash).not.toContain(result.token);
    expect(row.expiresAt.getTime() - T0).toBe(session.SESSION_ABSOLUTE_MS);
    expect(row.credentialTag).toBe(config.credentialTag);
    expect(row.totpStep).toBeNull();

    const audit = await prisma.adminAuditLog.findMany();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "login_success", sessionId: result.sessionId });
    const dump = JSON.stringify(audit);
    for (const secret of [PASSWORD, EMAIL, result.token, "203.0.113.10", env.ADMIN_PASSWORD_HASH]) {
      expect(dump).not.toContain(secret);
    }

    expect(await session.validateAdminSession(result.token, config, new Date(T0 + MIN))).toMatchObject({
      id: result.sessionId,
    });
  });

  it("e-mail sem diferenciar maiúsculas e com espaços nas pontas também entra", async () => {
    expect((await loginAt(T0, { email: "  ADMIN@Exemplo.Test " })).ok).toBe(true);
  });

  it("senha inválida: recusa, sem sessão, auditada como invalid_password", async () => {
    const result = await loginAt(T0, { password: `${PASSWORD}!` });
    expect(result).toEqual({ ok: false, reason: "invalid" });
    expect(await prisma.adminSession.count()).toBe(0);
    expect(await auditActions()).toEqual([{ action: "login_failed", reason: "invalid_password" }]);
  });

  it("e-mail inválido (mesmo com a senha certa): mesma resposta, auditada sem o e-mail digitado", async () => {
    const result = await loginAt(T0, { email: "intruso@exemplo.test" });
    expect(result).toEqual({ ok: false, reason: "invalid" });
    expect(await prisma.adminSession.count()).toBe(0);
    expect(await auditActions()).toEqual([{ action: "login_failed", reason: "invalid_email" }]);
    expect(JSON.stringify(await prisma.adminAuditLog.findMany())).not.toContain("intruso");
  });

  it("e-mail e senha inválidos: auditado como invalid_email_and_password", async () => {
    expect(await loginAt(T0, { email: "x@y.z", password: "errada" })).toEqual({ ok: false, reason: "invalid" });
    expect(await auditActions()).toEqual([{ action: "login_failed", reason: "invalid_email_and_password" }]);
  });

  it("sem configuração: recusa sem gravar nada", async () => {
    const result = await login.loginAdmin({ email: EMAIL, password: PASSWORD, ip: "x" }, new Date(T0), null);
    expect(result).toEqual({ ok: false, reason: "unconfigured" });
    expect(await prisma.adminAuditLog.count()).toBe(0);
    expect(await prisma.adminSession.count()).toBe(0);
  });

  it("dois logins válidos simultâneos abrem duas sessões (sem colisão no índice único legado)", async () => {
    const results = await Promise.all([loginAt(T0, { ip: "203.0.113.11" }), loginAt(T0, { ip: "203.0.113.12" })]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(await prisma.adminSession.count({ where: { totpStep: null } })).toBe(2);
  });

  // --- tentativas repetidas ---------------------------------------------------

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

    expect((await loginAt(T0 + 11_000, { ip: "198.51.100.20" })).ok).toBe(true);

    const later = T0 + login.LOGIN_WINDOW_MS + 5_000;
    expect((await loginAt(later)).ok).toBe(true);
  });

  it("e-mail errado conta para o limite do cliente como senha errada", async () => {
    for (let i = 0; i < login.LOGIN_MAX_FAILURES_PER_CLIENT; i++) {
      await loginAt(T0 + i * 1000, { email: `tentativa${i}@exemplo.test` });
    }
    expect(await loginAt(T0 + 10_000)).toEqual({ ok: false, reason: "blocked" });
  });

  it("primeiro login num dispositivo/IP nunca visto, sem histórico nenhum, entra", async () => {
    expect(await prisma.adminAuditLog.count()).toBe(0);
    expect((await loginAt(T0, { ip: "2001:db8:abcd:12::1" })).ok).toBe(true);
  });

  it("login válido de um cliente novo depois de 30+ falhas globais de outros clientes: entra, e o alerta sai uma vez", async () => {
    const alert = vi.spyOn(console, "error").mockImplementation(() => {});
    for (let i = 0; i < login.LOGIN_ATTACK_THRESHOLD + 10; i++) {
      const result = await loginAt(T0 + i * 1000, { password: "errada", ip: `192.0.2.${i + 1}` });
      expect(result).toEqual({ ok: false, reason: "invalid" });
    }
    expect(await prisma.adminAuditLog.count({ where: { action: "login_failed" } })).toBe(login.LOGIN_ATTACK_THRESHOLD + 10);

    // Computador novo, IP nunca visto, durante o ataque.
    expect((await loginAt(T0 + 60_000, { ip: "198.51.100.99" })).ok).toBe(true);

    expect(alert).toHaveBeenCalledTimes(1);
    const message = alert.mock.calls[0].join(" ");
    expect(message).toContain("ALERTA");
    for (const secret of [PASSWORD, EMAIL, "192.0.2."]) expect(message).not.toContain(secret);
    // Ninguém foi bloqueado: só falhas e o login certo.
    expect(await prisma.adminAuditLog.count({ where: { action: "login_blocked" } })).toBe(0);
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
      { email: EMAIL, password: PASSWORD, ip: "203.0.113.10" },
      new Date(T0 + 9_000),
      config,
    );
    expect(result).toEqual({ ok: false, reason: "blocked" });
  });

  // --- sessões ------------------------------------------------------------------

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

  it("trocar o e-mail ou a senha no ambiente invalida as sessões abertas", async () => {
    const { getAdminConfig } = await import("@/server/admin/config");
    const { token } = await openSession();
    const otherEmail = getAdminConfig({ ...env, ADMIN_LOGIN_EMAIL: "novo@exemplo.test" })!;
    expect(await session.validateAdminSession(token, otherEmail, new Date(T0 + MIN))).toBeNull();
    const rotated = { ...config, credentialTag: "outra-impressao" };
    expect(await session.validateAdminSession(token, rotated, new Date(T0 + MIN))).toBeNull();
  });

  it("sessão aberta no esquema anterior (senha + TOTP) não vale depois da troca", async () => {
    // Linha exatamente como a etapa 1 gravava: passo TOTP e impressão v1
    // (sha256 de "antero-admin-credentials:v1\0" + hash + "\0" + segredo).
    const token = session.generateSessionToken();
    const legacyTag = createHash("sha256")
      .update("antero-admin-credentials:v1\0")
      .update(env.ADMIN_PASSWORD_HASH)
      .update("\0")
      .update("JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP")
      .digest("hex")
      .slice(0, 32);
    await prisma.adminSession.create({
      data: {
        tokenHash: session.hashSessionToken(token),
        totpStep: Math.floor(T0 / 30_000),
        credentialTag: legacyTag,
        createdAt: new Date(T0),
        lastSeenAt: new Date(T0),
        expiresAt: new Date(T0 + session.SESSION_ABSOLUTE_MS),
      },
    });
    // Mesmo com a MESMA senha (mesmo hash) mantida na migração, a sessão cai.
    expect(await session.validateAdminSession(token, config, new Date(T0 + MIN))).toBeNull();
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

  // --- logout e encerrar todas ---------------------------------------------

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
    vi.stubEnv("ADMIN_LOGIN_EMAIL", env.ADMIN_LOGIN_EMAIL);
    vi.stubEnv("ADMIN_PASSWORD_HASH", env.ADMIN_PASSWORD_HASH);
    vi.stubEnv("APP_ENV", "local");
    vi.stubEnv("MAINTENANCE_MODE", "false");
    const sessionRoute = await import("@/app/api/admin/session/route");
    const headers = { origin: SITE, "sec-fetch-site": "same-origin" };

    const post = (body: unknown) =>
      sessionRoute.POST(
        new Request(`${SITE}/api/admin/session`, {
          method: "POST",
          headers: { ...headers, "content-type": "application/json", "x-forwarded-for": "203.0.113.50" },
          body: JSON.stringify(body),
        }),
      );

    const wrong = await post({ email: EMAIL, password: "errada" });
    expect(wrong.status).toBe(401);
    const wrongBody = await wrong.text();
    expect(wrongBody).not.toContain(EMAIL);

    const loginRes = await post({ email: EMAIL, password: PASSWORD });
    expect(loginRes.status).toBe(200);
    expect(await loginRes.json()).toEqual({ ok: true });
    const cookies = loginRes.headers.getSetCookie();
    expect(cookies).toHaveLength(1);
    const cookie = cookies[0].split(";")[0];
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
    vi.stubEnv("ADMIN_LOGIN_EMAIL", "");
    vi.stubEnv("ADMIN_PASSWORD_HASH", "");
    const sessionRoute = await import("@/app/api/admin/session/route");
    const res = await sessionRoute.POST(
      new Request(`${SITE}/api/admin/session`, {
        method: "POST",
        headers: { origin: SITE, "content-type": "application/json" },
        body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
      }),
    );
    expect(res.status).toBe(503);
    expect(await prisma.adminAuditLog.count()).toBe(0);
  });
});
