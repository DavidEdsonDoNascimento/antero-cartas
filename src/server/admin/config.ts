import { createHash, createHmac, hkdfSync } from "node:crypto";
import type { Secret } from "otpauth";
import { getAppEnv } from "@/lib/appEnv";
import { parseAdminPasswordHash, type ParsedPasswordHash } from "@/server/admin/password";
import { parseTotpSecret } from "@/server/admin/totp";

/**
 * Configuração da conta administrativa única, lida do ambiente do SERVIDOR a
 * cada uso (nunca `NEXT_PUBLIC_*`, nunca argumento de build):
 *
 * - `ADMIN_PASSWORD_HASH` — hash scrypt da senha (`pnpm admin:credentials`);
 * - `ADMIN_TOTP_SECRET`   — segredo base32 do aplicativo autenticador.
 *
 * Falha fechada: qualquer uma ausente ou inválida desliga o painel inteiro
 * (login recusado, toda sessão existente deixa de valer). O site público não
 * depende disto e continua no ar.
 */
export interface AdminConfig {
  passwordHash: ParsedPasswordHash;
  totpSecret: Secret;
  /**
   * Impressão das credenciais vigentes. Gravada em cada sessão: trocar a
   * senha ou o segredo TOTP invalida todas as sessões abertas, sem script.
   */
  credentialTag: string;
  /** Chave HMAC do `clientKey` da auditoria, derivada do segredo TOTP (HKDF). */
  clientKeySecret: Buffer;
}

let warnedInvalid = false;

export function getAdminConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): AdminConfig | null {
  const rawHash = env.ADMIN_PASSWORD_HASH?.trim();
  const rawSecret = env.ADMIN_TOTP_SECRET?.trim();
  if (!rawHash && !rawSecret) return null;

  const passwordHash = parseAdminPasswordHash(rawHash);
  const totpSecret = parseTotpSecret(rawSecret);
  if (!passwordHash || !totpSecret) {
    // Configuração pela metade ou malformada: avisa uma vez, sem citar valor.
    if (!warnedInvalid) {
      warnedInvalid = true;
      console.warn(
        "[admin] ADMIN_PASSWORD_HASH/ADMIN_TOTP_SECRET ausente ou inválida — painel administrativo desligado.",
      );
    }
    return null;
  }

  const credentialTag = createHash("sha256")
    .update("antero-admin-credentials:v1\0")
    .update(rawHash!)
    .update("\0")
    .update(totpSecret.base32)
    .digest("hex")
    .slice(0, 32);
  const clientKeySecret = Buffer.from(
    hkdfSync("sha256", Buffer.from(totpSecret.bytes), "antero-admin", "client-key:v1", 32),
  );

  return { passwordHash, totpSecret, credentialTag, clientKeySecret };
}

export function isAdminConfigured(): boolean {
  return getAdminConfig() !== null;
}

/**
 * Identificador do cliente para a auditoria e o limite de tentativas: HMAC do
 * IP, nunca o IP em claro. Sem IP conhecido, todos caem na mesma chave: o
 * limite passa a valer para o conjunto (bloqueia mais cedo, nunca mais tarde).
 */
export function deriveClientKey(config: AdminConfig, ip: string | null): string {
  return createHmac("sha256", config.clientKeySecret)
    .update(ip?.trim() || "unknown")
    .digest("hex")
    .slice(0, 32);
}

/** Cookie `Secure` (e prefixo `__Host-`) em produção, decidido por APP_ENV como o HSTS (D57). */
export function isSecureCookieEnv(): boolean {
  return getAppEnv() === "production";
}
