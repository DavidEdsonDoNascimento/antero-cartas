import { Secret, TOTP } from "otpauth";

/**
 * TOTP (RFC 6238) do login administrativo, sobre a biblioteca `otpauth` — o
 * algoritmo não é reimplementado aqui. Parâmetros padrão dos aplicativos
 * autenticadores: SHA-1, 6 dígitos, 30 s.
 *
 * Sem imports com alias (`@/`): este módulo também é usado pelo script
 * `scripts/adminCredentials.ts`, que roda fora do Next.
 */

export const TOTP_PERIOD_SECONDS = 30;
/** Tolerância de relógio: aceita o passo anterior e o seguinte (±30 s). */
const TOTP_WINDOW = 1;
/** 160 bits, o tamanho recomendado pela RFC 4226 para segredos HMAC-SHA1. */
const SECRET_BYTES = 20;
const CODE_RE = /^\d{6}$/;

const ISSUER = "Antero Cartas";
const LABEL = "admin";

function buildTotp(secret: Secret): TOTP {
  return new TOTP({
    issuer: ISSUER,
    label: LABEL,
    algorithm: "SHA1",
    digits: 6,
    period: TOTP_PERIOD_SECONDS,
    secret,
  });
}

/** Segredo base32 válido e com pelo menos 160 bits; senão `null` (admin desligado). */
export function parseTotpSecret(raw: string | undefined): Secret | null {
  const value = raw?.trim().replace(/\s+/g, "").toUpperCase();
  if (!value) return null;
  try {
    const secret = Secret.fromBase32(value);
    return secret.bytes.length >= SECRET_BYTES ? secret : null;
  } catch {
    return null;
  }
}

/**
 * Passo TOTP em que o código é válido (contando a tolerância), ou `null`.
 * O passo é o que permite recusar a reutilização: cada login consome o seu
 * e nenhum outro pode usar um passo igual ou anterior (`AdminSession.totpStep`).
 */
export function matchTotpStep(secret: Secret, code: string, nowMs: number): number | null {
  if (!CODE_RE.test(code)) return null;
  const delta = buildTotp(secret).validate({ token: code, timestamp: nowMs, window: TOTP_WINDOW });
  if (delta === null) return null;
  return Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS) + delta;
}

export function generateTotpSecret(): string {
  return new Secret({ size: SECRET_BYTES }).base32;
}

/** URI `otpauth://` para o QR Code do aplicativo autenticador. Contém o segredo. */
export function buildOtpAuthUri(secret: Secret): string {
  return buildTotp(secret).toString();
}

/** Só para testes: código de um passo qualquer. */
export function generateTotpCode(secret: Secret, nowMs: number): string {
  return buildTotp(secret).generate({ timestamp: nowMs });
}
