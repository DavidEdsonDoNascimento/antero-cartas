/**
 * Teto de verificações de senha simultâneas (sem banco, determinístico).
 *
 * scrypt usa 32 MiB e roda no pool de threads do Node, o mesmo que lê as
 * fotos do disco: uma rajada de logins não pode deixar o site público lento.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { verifyMock } = vi.hoisted(() => ({ verifyMock: vi.fn() }));

vi.mock("@/lib/db", () => ({
  prisma: {
    adminAuditLog: { count: vi.fn(async () => 0), create: vi.fn(async () => ({})) },
  },
}));
vi.mock("@/server/admin/password", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/admin/password")>()),
  verifyAdminPassword: verifyMock,
}));

const { prisma } = await import("@/lib/db");
const { hashAdminPassword } = await import("@/server/admin/password");
const { generateTotpSecret } = await import("@/server/admin/totp");
const { getAdminConfig } = await import("@/server/admin/config");
const { loginAdmin, resetAdminLoginMemoryLimits } = await import("@/server/admin/login");

const config = getAdminConfig({
  ADMIN_PASSWORD_HASH: await hashAdminPassword("frase-senha de teste longa", { log2N: 14, r: 8, p: 1 }),
  ADMIN_TOTP_SECRET: generateTotpSecret(),
})!;

beforeEach(() => {
  vi.clearAllMocks();
  resetAdminLoginMemoryLimits();
});

describe("teto de verificações simultâneas", () => {
  it("com 2 verificações em andamento, as seguintes são recusadas sem calcular nem gravar", async () => {
    const pending: Array<(ok: boolean) => void> = [];
    verifyMock.mockImplementation(() => new Promise<boolean>((resolve) => pending.push(resolve)));

    const attempts = Array.from({ length: 6 }, (_, i) =>
      loginAdmin({ password: "errada", code: "000000", ip: `192.0.2.${i + 1}` }, new Date(), config),
    );
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    // As 4 excedentes já responderam, sem esperar as que estão calculando.
    pending.forEach((resolve) => resolve(false));
    const results = await Promise.all(attempts);

    expect(verifyMock).toHaveBeenCalledTimes(2);
    expect(results.filter((r) => !r.ok && r.reason === "blocked")).toHaveLength(4);
    expect(results.filter((r) => !r.ok && r.reason === "invalid")).toHaveLength(2);
    expect(prisma.adminAuditLog.create).toHaveBeenCalledTimes(2);
  });

  it("a vaga é liberada mesmo quando a verificação falha com erro", async () => {
    verifyMock.mockRejectedValueOnce(new Error("falha simulada")).mockRejectedValueOnce(new Error("falha simulada"));
    for (const ip of ["192.0.2.1", "192.0.2.2"]) {
      await expect(loginAdmin({ password: "x", code: "000000", ip }, new Date(), config)).rejects.toThrow();
    }
    verifyMock.mockResolvedValue(false);
    const result = await loginAdmin({ password: "x", code: "000000", ip: "192.0.2.3" }, new Date(), config);
    expect(result).toEqual({ ok: false, reason: "invalid" });
  });

  it("rajada do mesmo cliente para no limitador em memória, antes do banco", async () => {
    verifyMock.mockResolvedValue(false);
    for (let i = 0; i < 15; i++) {
      await loginAdmin({ password: "x", code: "000000", ip: "192.0.2.50" }, new Date(), config);
    }
    expect(verifyMock).toHaveBeenCalledTimes(10);
    // Só as 10 admitidas consultam o bloqueio (2 contagens cada); senha errada não consulta o contador global.
    expect(vi.mocked(prisma.adminAuditLog.count).mock.calls.length).toBe(20);
  });
});

describe("alerta de senha vazada", () => {
  it("dispara mesmo se falhas simultâneas fizerem a contagem pular o limite", async () => {
    const alert = vi.spyOn(console, "error").mockImplementation(() => {});
    verifyMock.mockResolvedValue(true);
    vi.mocked(prisma.adminAuditLog.count)
      .mockResolvedValueOnce(0) // falhas deste cliente
      .mockResolvedValueOnce(4) // falhas com senha correta, antes desta
      .mockResolvedValueOnce(6); // depois: outra falha foi gravada no meio

    // Código com letras nunca confere: senha certa + TOTP errado.
    await loginAdmin({ password: "certa", code: "abcdef", ip: "192.0.2.60" }, new Date(), config);

    expect(alert).toHaveBeenCalledTimes(1);
    alert.mockRestore();
  });
});
