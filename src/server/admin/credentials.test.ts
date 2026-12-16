/**
 * Credenciais do painel (sem banco): hash da senha, e-mail e leitura da
 * configuração do ambiente, que precisa falhar fechada.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  hashAdminPassword,
  parseAdminPasswordHash,
  verifyAdminPassword,
  type ScryptParams,
} from "@/server/admin/password";
import { adminEmailMatches, deriveClientKey, getAdminConfig } from "@/server/admin/config";

/** Parâmetros mínimos aceitos, para o teste não gastar 32 MiB por hash. */
const FAST: ScryptParams = { log2N: 14, r: 8, p: 1 };
const PASSWORD = "uma frase-senha de teste bem longa";
const EMAIL = "admin@exemplo.test";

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

describe("configuração do ambiente (falha fechada)", () => {
  async function validEnv() {
    return {
      ADMIN_LOGIN_EMAIL: EMAIL,
      ADMIN_PASSWORD_HASH: await hashAdminPassword(PASSWORD, FAST),
    };
  }

  it("sem nenhuma variável: painel desligado, sem aviso", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(getAdminConfig({})).toBeNull();
    expect(getAdminConfig({ ADMIN_LOGIN_EMAIL: "  ", ADMIN_PASSWORD_HASH: "" })).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("configuração pela metade ou inválida: desligado, e o aviso não cita valor", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const env = await validEnv();
    expect(getAdminConfig({ ADMIN_PASSWORD_HASH: env.ADMIN_PASSWORD_HASH })).toBeNull();
    expect(getAdminConfig({ ADMIN_LOGIN_EMAIL: EMAIL })).toBeNull();
    expect(getAdminConfig({ ADMIN_LOGIN_EMAIL: EMAIL, ADMIN_PASSWORD_HASH: "senha-em-texto-puro" })).toBeNull();
    expect(getAdminConfig({ ADMIN_LOGIN_EMAIL: "sem-arroba", ADMIN_PASSWORD_HASH: env.ADMIN_PASSWORD_HASH })).toBeNull();
    for (const call of warn.mock.calls) {
      const text = call.join(" ");
      expect(text).not.toContain(EMAIL);
      expect(text).not.toContain("senha-em-texto-puro");
      expect(text).not.toContain(env.ADMIN_PASSWORD_HASH);
    }
  });

  it("ADMIN_TOTP_SECRET antiga é ignorada (só um aviso, sem o valor)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const env = await validEnv();
    const config = getAdminConfig({ ...env, ADMIN_TOTP_SECRET: "SEGREDOANTIGOQUALQUER" })!;
    expect(config).not.toBeNull();
    expect(config.credentialTag).toBe(getAdminConfig(env)!.credentialTag);
    for (const call of warn.mock.calls) expect(call.join(" ")).not.toContain("SEGREDOANTIGOQUALQUER");
  });

  it("configuração completa: ativa, com impressão que muda se o e-mail ou a senha mudar", async () => {
    const env = await validEnv();
    const config = getAdminConfig(env)!;
    expect(config).not.toBeNull();
    expect(config.email).toBe(EMAIL);
    expect(getAdminConfig(env)!.credentialTag).toBe(config.credentialTag);
    // E-mail é normalizado: caixa e espaços não mudam a impressão.
    expect(getAdminConfig({ ...env, ADMIN_LOGIN_EMAIL: ` ${EMAIL.toUpperCase()} ` })!.credentialTag).toBe(
      config.credentialTag,
    );

    const otherPassword = { ...env, ADMIN_PASSWORD_HASH: await hashAdminPassword("outra frase-senha bem longa", FAST) };
    const otherEmail = { ...env, ADMIN_LOGIN_EMAIL: "outro@exemplo.test" };
    expect(getAdminConfig(otherPassword)!.credentialTag).not.toBe(config.credentialTag);
    expect(getAdminConfig(otherEmail)!.credentialTag).not.toBe(config.credentialTag);
  });

  it("a impressão não contém o e-mail nem o hash", async () => {
    const env = await validEnv();
    const { credentialTag } = getAdminConfig(env)!;
    expect(credentialTag).toMatch(/^[0-9a-f]{32}$/);
    expect(env.ADMIN_PASSWORD_HASH).not.toContain(credentialTag);
  });

  it("e-mail confere sem diferenciar maiúsculas nem espaços nas pontas", async () => {
    const config = getAdminConfig(await validEnv())!;
    expect(adminEmailMatches(config, EMAIL)).toBe(true);
    expect(adminEmailMatches(config, ` Admin@Exemplo.TEST `)).toBe(true);
    expect(adminEmailMatches(config, "admin@exemplo.tes")).toBe(false);
    expect(adminEmailMatches(config, "")).toBe(false);
    expect(adminEmailMatches(config, "x".repeat(5000))).toBe(false);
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
