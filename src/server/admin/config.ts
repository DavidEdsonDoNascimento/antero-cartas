import { createHash, createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { getAppEnv } from "@/lib/appEnv";
import { parseAdminPasswordHash, type ParsedPasswordHash } from "@/server/admin/password";

/**
 * Configuração da conta administrativa única, lida do ambiente do SERVIDOR a
 * cada uso (nunca `NEXT_PUBLIC_*`, nunca argumento de build):
 *
 * - `ADMIN_LOGIN_EMAIL`   — e-mail que identifica a conta (comparado sem
 *   diferenciar maiúsculas);
 * - `ADMIN_PASSWORD_HASH` — hash scrypt da senha (`pnpm admin:credentials`).
 *
 * Falha fechada: qualquer uma ausente ou inválida desliga o painel inteiro
 * (login recusado, toda sessão existente deixa de valer). O site público não
 * depende disto e continua no ar.
 */
export interface AdminConfig {
  /** E-mail normalizado (minúsculas, sem espaços nas pontas). */
  email: string;
  passwordHash: ParsedPasswordHash;
  /**
   * Impressão das credenciais vigentes. Gravada em cada sessão: trocar o
   * e-mail ou a senha invalida todas as sessões abertas, sem script.
   */
  credentialTag: string;
  /** Chave HMAC do `clientKey` da auditoria, derivada do hash da senha (HKDF). */
  clientKeySecret: Buffer;
}

/**
 * Versão do esquema de credenciais, parte da impressão gravada nas sessões.
 * v1 = senha + TOTP (etapa 1, já em produção); v2 = e-mail + senha. Como a
 * impressão muda de formato, toda sessão aberta no esquema anterior deixa de
 * valer no primeiro acesso depois do deploy — sem migration nem script.
 */
const CREDENTIAL_SCHEME = "antero-admin-credentials:v2";

/** Formato mínimo; a conta é uma só, então basta impedir valor claramente errado. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;

export function normalizeAdminEmail(raw: string | undefined): string | null {
  const value = raw?.trim().toLowerCase();
  if (!value || value.length > MAX_EMAIL_LENGTH || !EMAIL_RE.test(value)) return null;
  return value;
}

let warnedInvalid = false;
let warnedLegacyTotp = false;

export function getAdminConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): AdminConfig | null {
  const rawEmail = env.ADMIN_LOGIN_EMAIL?.trim();
  const rawHash = env.ADMIN_PASSWORD_HASH?.trim();

  if (env.ADMIN_TOTP_SECRET?.trim() && !warnedLegacyTotp) {
    warnedLegacyTotp = true;
    console.warn("[admin] ADMIN_TOTP_SECRET não é mais usada (login por e-mail e senha). Pode ser removida.");
  }

  if (!rawEmail && !rawHash) return null;

  const email = normalizeAdminEmail(rawEmail);
  const passwordHash = parseAdminPasswordHash(rawHash);
  if (!email || !passwordHash) {
    // Configuração pela metade ou malformada: avisa uma vez, sem citar valor.
    if (!warnedInvalid) {
      warnedInvalid = true;
      console.warn(
        "[admin] ADMIN_LOGIN_EMAIL/ADMIN_PASSWORD_HASH ausente ou inválida — painel administrativo desligado.",
      );
    }
    return null;
  }

  const credentialTag = createHash("sha256")
    .update(`${CREDENTIAL_SCHEME}\0`)
    .update(email)
    .update("\0")
    .update(rawHash!)
    .digest("hex")
    .slice(0, 32);
  // Chave HMAC do clientKey: HKDF do hash armazenado (sal + derivada), que
  // é segredo de runtime; o rótulo próprio a separa de qualquer outro uso.
  const clientKeySecret = Buffer.from(
    hkdfSync("sha256", Buffer.concat([passwordHash.salt, passwordHash.hash]), "antero-admin", "client-key:v2", 32),
  );

  return { email, passwordHash, credentialTag, clientKeySecret };
}

export function isAdminConfigured(): boolean {
  return getAdminConfig() !== null;
}

/**
 * Compara o e-mail digitado com o configurado em tempo constante (sobre o
 * SHA-256 dos dois), para o tempo de resposta não indicar se o e-mail existe.
 */
export function adminEmailMatches(config: AdminConfig, typed: string): boolean {
  const a = createHash("sha256").update(typed.trim().toLowerCase()).digest();
  const b = createHash("sha256").update(config.email).digest();
  return timingSafeEqual(a, b);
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
