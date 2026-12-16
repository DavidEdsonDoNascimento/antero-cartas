/**
 * Credenciais do painel (sem banco): hash da senha, TOTP e leitura da
 * configuração do ambiente, que precisa falhar fechada.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  hashAdminPassword,
  parseAdminPasswordHash,
  verifyAdminPassword,
  type ScryptParams,
} from "@/server/admin/password";
import {
  TOTP_PERIOD_SECONDS,
  generateTotpCode,
  generateTotpSecret,
  matchTotpStep,
  parseTotpSecret,
} from "@/server/admin/totp";
import { deriveClientKey, getAdminConfig } from "@/server/admin/config";

/** Parâmetros mínimos aceitos, para o teste não gastar 32 MiB por hash. */
const FAST: ScryptParams = { log2N: 14, r: 8, p: 1 };
const PASSWORD = "uma frase-senha de teste bem longa";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("senha (scrypt)", () => {
  it("verifica a senha certa e recusa a errada", async () => {
    const parsed = parseAdminPasswordHash(await hashAdminPassword(PASSWORD, FAST))!;
    expect(parsed).not.toBeNull();
    expect(await verifyAdminPassword(PASSWORD, parsed)).toBe(true);
    expect(await verifyAdminPassword(`${PASSWORD} `, parsed)).toBe(false);
    expect(await verifyAdminPassword("", parsed)).toBe(false);
    expect(await verifyAdminPassword("x".repeat(1025), parsed)).toBe(false);
  });

  it("o hash não contém a senha nem `$` (o .env do Next expandiria)", async () => {
    const hash = await hashAdminPassword(PASSWORD, FAST);
    expect(hash).toMatch(/^scrypt:14:8:1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/);
    expect(hash).not.toContain("$");
    expect(hash).not.toContain(PASSWORD);
  });

  it("sal aleatório: a mesma senha gera hashes diferentes", async () => {
    expect(await hashAdminPassword(PASSWORD, FAST)).not.toBe(await hashAdminPassword(PASSWORD, FAST));
  });

  it.each([
    ["vazio", ""],
    ["texto puro", "minha-senha"],
    ["prefixo errado", "bcrypt:14:8:1:AAAAAAAAAAAAAAAAAAAAAA:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"],
    ["N fraco demais", "scrypt:10:8:1:AAAAAAAAAAAAAAAAAAAAAA:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"],
    ["sal curto", "scrypt:15:8:3:AAAA:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"],
    ["campos a menos", "scrypt:15:8:3:AAAAAAAAAAAAAAAAAAAAAA"],
  ])("recusa hash malformado (%s)", (_label, raw) => {
    expect(parseAdminPasswordHash(raw)).toBeNull();
  });
});

describe("TOTP", () => {
  const secret = parseTotpSecret(generateTotpSecret())!;
  const now = Date.UTC(2026, 11, 16, 12, 0, 10);
  const step = Math.floor(now / 1000 / TOTP_PERIOD_SECONDS);

  it("aceita o código do passo atual e devolve o passo", () => {
    expect(matchTotpStep(secret, generateTotpCode(secret, now), now)).toBe(step);
  });

  it("tolera ±1 passo de relógio, devolvendo o passo do código", () => {
    const previous = generateTotpCode(secret, now - 30_000);
    const next = generateTotpCode(secret, now + 30_000);
    expect(matchTotpStep(secret, previous, now)).toBe(step - 1);
    expect(matchTotpStep(secret, next, now)).toBe(step + 1);
  });

  it("recusa código de fora da janela, de outro segredo ou malformado", () => {
    const other = parseTotpSecret(generateTotpSecret())!;
    const code = generateTotpCode(secret, now);
    const stale = generateTotpCode(secret, now - 5 * 60_000);
    // Um código antigo pode coincidir por acaso com o atual (1 em 10^6):
    // só vale a asserção quando são diferentes.
    if (stale !== code) expect(matchTotpStep(secret, stale, now)).toBeNull();
    if (generateTotpCode(other, now) !== code) {
      expect(matchTotpStep(other, code, now)).toBeNull();
    }
    expect(matchTotpStep(secret, "12345", now)).toBeNull();
    expect(matchTotpStep(secret, "abcdef", now)).toBeNull();
    expect(matchTotpStep(secret, `${code}0`, now)).toBeNull();
  });

  it("segredo inválido ou curto demais é recusado", () => {
    expect(parseTotpSecret(undefined)).toBeNull();
    expect(parseTotpSecret("não é base32!")).toBeNull();
    expect(parseTotpSecret("JBSWY3DPEHPK3PXP")).toBeNull(); // 80 bits
    expect(parseTotpSecret(generateTotpSecret())).not.toBeNull(); // 160 bits
  });
});

describe("configuração do ambiente (falha fechada)", () => {
  async function validEnv() {
    return {
      ADMIN_PASSWORD_HASH: await hashAdminPassword(PASSWORD, FAST),
      ADMIN_TOTP_SECRET: generateTotpSecret(),
    };
  }

  it("sem nenhuma variável: painel desligado, sem aviso", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(getAdminConfig({})).toBeNull();
    expect(getAdminConfig({ ADMIN_PASSWORD_HASH: "  ", ADMIN_TOTP_SECRET: "" })).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("configuração pela metade ou inválida: desligado, e o aviso não cita valor", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const env = await validEnv();
    expect(getAdminConfig({ ADMIN_PASSWORD_HASH: env.ADMIN_PASSWORD_HASH })).toBeNull();
    expect(getAdminConfig({ ADMIN_TOTP_SECRET: env.ADMIN_TOTP_SECRET })).toBeNull();
    expect(
      getAdminConfig({ ADMIN_PASSWORD_HASH: "senha-em-texto-puro", ADMIN_TOTP_SECRET: env.ADMIN_TOTP_SECRET }),
    ).toBeNull();
    for (const call of warn.mock.calls) {
      const text = call.join(" ");
      expect(text).not.toContain(env.ADMIN_TOTP_SECRET!);
      expect(text).not.toContain("senha-em-texto-puro");
    }
  });

  it("configuração completa: ativa, com impressão que muda se qualquer credencial mudar", async () => {
    const env = await validEnv();
    const config = getAdminConfig(env)!;
    expect(config).not.toBeNull();
    expect(getAdminConfig(env)!.credentialTag).toBe(config.credentialTag);

    const otherPassword = { ...env, ADMIN_PASSWORD_HASH: await hashAdminPassword("outra frase-senha bem longa", FAST) };
    const otherSecret = { ...env, ADMIN_TOTP_SECRET: generateTotpSecret() };
    expect(getAdminConfig(otherPassword)!.credentialTag).not.toBe(config.credentialTag);
    expect(getAdminConfig(otherSecret)!.credentialTag).not.toBe(config.credentialTag);
  });

  it("clientKey é um HMAC estável do IP, nunca o IP em claro", async () => {
    const config = getAdminConfig(await validEnv())!;
    const key = deriveClientKey(config, "203.0.113.7");
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(key).not.toContain("203.0.113.7");
    expect(deriveClientKey(config, "203.0.113.7")).toBe(key);
    expect(deriveClientKey(config, "203.0.113.8")).not.toBe(key);
    expect(deriveClientKey(config, null)).toBe(deriveClientKey(config, ""));
  });
});
