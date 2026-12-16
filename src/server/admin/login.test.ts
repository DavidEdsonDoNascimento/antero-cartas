/**
 * Política de tentativas do login (sem banco, determinístico): teto de
 * verificações simultâneas, rajada em memória, e-mail errado com o mesmo
 * custo e o alerta de ataque distribuído (que não bloqueia).
 *
 * scrypt usa 32 MiB e roda no pool de threads do Node, o mesmo que lê as
 * fotos do disco: uma rajada de logins não pode deixar o site público lento.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { verifyMock } = vi.hoisted(() => ({ verifyMock: vi.fn() }));

vi.mock("@/lib/db", () => ({
  prisma: {
    adminAuditLog: {
      count: vi.fn(async () => 0),
      create: vi.fn(async () => ({})),
    },
  },
}));
vi.mock("@/server/admin/password", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/admin/password")>()),
  verifyAdminPassword: verifyMock,
}));

const { prisma } = await import("@/lib/db");
const { hashAdminPassword } = await import("@/server/admin/password");
const { getAdminConfig } = await import("@/server/admin/config");
const { LOGIN_ATTACK_THRESHOLD, LOGIN_MAX_FAILURES_PER_CLIENT, loginAdmin, resetAdminLoginMemoryLimits } =
  await import("@/server/admin/login");

const EMAIL = "admin@exemplo.test";
const config = getAdminConfig({
  ADMIN_LOGIN_EMAIL: EMAIL,
  ADMIN_PASSWORD_HASH: await hashAdminPassword("frase-senha de teste longa", { log2N: 14, r: 8, p: 1 }),
})!;

const count = vi.mocked(prisma.adminAuditLog.count);
const create = vi.mocked(prisma.adminAuditLog.create);

/** Simula as contagens de falhas: deste cliente (bloqueio) e global (alerta). */
function mockCounts(perClient: number, global: number) {
  count.mockImplementation((async (args: { where: { clientKey?: string } }) =>
    args.where.clientKey ? perClient : global) as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCounts(0, 0);
  resetAdminLoginMemoryLimits();
});

describe("teto de verificações simultâneas", () => {
  it("com 2 verificações em andamento, as seguintes são recusadas sem calcular nem gravar", async () => {
    const pending: Array<(ok: boolean) => void> = [];
    verifyMock.mockImplementation(() => new Promise<boolean>((resolve) => pending.push(resolve)));

    const attempts = Array.from({ length: 6 }, (_, i) =>
      loginAdmin({ email: EMAIL, password: "errada", ip: `192.0.2.${i + 1}` }, new Date(), config),
    );
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    // As 4 excedentes já responderam, sem esperar as que estão calculando.
    pending.forEach((resolve) => resolve(false));
    const results = await Promise.all(attempts);

    expect(verifyMock).toHaveBeenCalledTimes(2);
    expect(results.filter((r) => !r.ok && r.reason === "blocked")).toHaveLength(4);
    expect(results.filter((r) => !r.ok && r.reason === "invalid")).toHaveLength(2);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("a vaga é liberada mesmo quando a verificação falha com erro", async () => {
    verifyMock.mockRejectedValueOnce(new Error("falha simulada")).mockRejectedValueOnce(new Error("falha simulada"));
    for (const ip of ["192.0.2.1", "192.0.2.2"]) {
      await expect(loginAdmin({ email: EMAIL, password: "x", ip }, new Date(), config)).rejects.toThrow();
    }
    verifyMock.mockResolvedValue(false);
    const result = await loginAdmin({ email: EMAIL, password: "x", ip: "192.0.2.3" }, new Date(), config);
    expect(result).toEqual({ ok: false, reason: "invalid" });
  });

  it("rajada do mesmo cliente para no limitador em memória, antes do banco", async () => {
    verifyMock.mockResolvedValue(false);
    for (let i = 0; i < 15; i++) {
      await loginAdmin({ email: EMAIL, password: "x", ip: "192.0.2.50" }, new Date(), config);
    }
    expect(verifyMock).toHaveBeenCalledTimes(10);
    // Só as 10 admitidas tocam o banco: contagem do cliente + contagem do alerta.
    expect(count.mock.calls.length).toBe(20);
  });
});

describe("e-mail errado", () => {
  it("verifica a senha do mesmo jeito (mesmo custo) e responde igual à senha errada", async () => {
    verifyMock.mockResolvedValue(true);
    const wrongEmail = await loginAdmin({ email: "outro@exemplo.test", password: "certa", ip: "192.0.2.70" }, new Date(), config);
    verifyMock.mockResolvedValue(false);
    const wrongPassword = await loginAdmin({ email: EMAIL, password: "errada", ip: "192.0.2.71" }, new Date(), config);

    expect(verifyMock).toHaveBeenCalledTimes(2);
    expect(wrongEmail).toEqual({ ok: false, reason: "invalid" });
    expect(wrongPassword).toEqual(wrongEmail);
    const reasons = create.mock.calls.map(([arg]) => (arg as { data: { metadata: { reason: string } } }).data.metadata.reason);
    expect(reasons).toEqual(["invalid_email", "invalid_password"]);
    // A auditoria não guarda o e-mail digitado.
    expect(JSON.stringify(create.mock.calls)).not.toContain("outro@exemplo.test");
  });
});

describe("ataque distribuído (só alerta, nunca bloqueia)", () => {
  it("com o limiar global atingido, cliente novo continua sendo verificado normalmente", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockCounts(0, LOGIN_ATTACK_THRESHOLD * 10);
    verifyMock.mockResolvedValue(false);
    const result = await loginAdmin({ email: EMAIL, password: "x", ip: "198.51.100.1" }, new Date(), config);
    // Chegou à verificação (não foi bloqueado); só a senha que estava errada.
    expect(result).toEqual({ ok: false, reason: "invalid" });
    expect(verifyMock).toHaveBeenCalledTimes(1);
  });

  it("alerta uma vez por janela, sem dado sensível; abaixo do limiar, nenhum alerta", async () => {
    const alert = vi.spyOn(console, "error").mockImplementation(() => {});
    verifyMock.mockResolvedValue(false);

    mockCounts(0, LOGIN_ATTACK_THRESHOLD - 1);
    await loginAdmin({ email: EMAIL, password: "senha-errada", ip: "198.51.100.2" }, new Date(), config);
    expect(alert).not.toHaveBeenCalled();

    mockCounts(0, LOGIN_ATTACK_THRESHOLD);
    for (const ip of ["198.51.100.3", "198.51.100.4", "198.51.100.5"]) {
      await loginAdmin({ email: "outro@exemplo.test", password: "senha-errada", ip }, new Date(), config);
    }
    expect(alert).toHaveBeenCalledTimes(1);
    const message = alert.mock.calls[0].join(" ");
    expect(message).toContain("ALERTA");
    for (const secret of ["senha-errada", "outro@exemplo.test", EMAIL, "198.51.100"]) {
      expect(message).not.toContain(secret);
    }
  });

  it("o limite por cliente continua valendo", async () => {
    mockCounts(LOGIN_MAX_FAILURES_PER_CLIENT, 0);
    const result = await loginAdmin({ email: EMAIL, password: "x", ip: "203.0.113.9" }, new Date(), config);
    expect(result).toEqual({ ok: false, reason: "blocked" });
    expect(verifyMock).not.toHaveBeenCalled();
  });
});
