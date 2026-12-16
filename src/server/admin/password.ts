import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

/**
 * Hash da senha administrativa com scrypt (`node:crypto`), sem dependência
 * nova. Parâmetros dentro das opções mínimas da OWASP para scrypt:
 * N = 2^15 (32 MiB), r = 8, p = 3.
 *
 * Formato guardado em `ADMIN_PASSWORD_HASH`:
 *   scrypt:<log2 N>:<r>:<p>:<sal base64url>:<hash base64url>
 *
 * Sem `$` de propósito: o carregador de `.env` do Next expande `$VAR`, e um
 * hash no formato PHC (`$scrypt$...`) chegaria corrompido ao servidor.
 *
 * Sem imports com alias (`@/`): este módulo também é usado pelo script
 * `scripts/adminCredentials.ts`, que roda fora do Next.
 */

export interface ScryptParams {
  log2N: number;
  r: number;
  p: number;
}

export interface ParsedPasswordHash extends ScryptParams {
  salt: Buffer;
  hash: Buffer;
}

export const DEFAULT_SCRYPT_PARAMS: ScryptParams = { log2N: 15, r: 8, p: 3 };

/** Tamanho mínimo exigido ao gerar (não ao verificar): frase-senha ou gerenciador. */
export const MIN_ADMIN_PASSWORD_LENGTH = 16;
/** Teto do que o servidor aceita verificar — evita gastar scrypt com corpos enormes. */
export const MAX_ADMIN_PASSWORD_LENGTH = 1024;

const SALT_BYTES = 16;
const HASH_BYTES = 32;
const B64URL_RE = /^[A-Za-z0-9_-]+$/;

function scryptAsync(password: string, salt: Buffer, params: ScryptParams, keylen: number): Promise<Buffer> {
  const N = 2 ** params.log2N;
  const options: ScryptOptions = {
    N,
    r: params.r,
    p: params.p,
    // scrypt usa ~128·N·r bytes (32 MiB aqui) e o teto padrão do Node é
    // justamente 32 MiB, sem folga: reserva o dobro.
    maxmem: 256 * N * params.r,
  };
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, options, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashAdminPassword(
  password: string,
  params: ScryptParams = DEFAULT_SCRYPT_PARAMS,
): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await scryptAsync(password, salt, params, HASH_BYTES);
  return [
    "scrypt",
    params.log2N,
    params.r,
    params.p,
    salt.toString("base64url"),
    hash.toString("base64url"),
  ].join(":");
}

/**
 * Lê o formato acima. Devolve `null` para qualquer coisa fora dele ou com
 * parâmetros fora de uma faixa sensata — o chamador trata como "admin não
 * configurado" (falha fechada), nunca como senha vazia.
 */
export function parseAdminPasswordHash(raw: string | undefined): ParsedPasswordHash | null {
  if (!raw) return null;
  const parts = raw.trim().split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return null;
  const [, log2NRaw, rRaw, pRaw, saltRaw, hashRaw] = parts;
  const log2N = Number(log2NRaw);
  const r = Number(rRaw);
  const p = Number(pRaw);
  if (!Number.isInteger(log2N) || log2N < 14 || log2N > 20) return null;
  if (!Number.isInteger(r) || r < 8 || r > 32) return null;
  if (!Number.isInteger(p) || p < 1 || p > 16) return null;
  if (!B64URL_RE.test(saltRaw) || !B64URL_RE.test(hashRaw)) return null;
  const salt = Buffer.from(saltRaw, "base64url");
  const hash = Buffer.from(hashRaw, "base64url");
  if (salt.length < 16 || hash.length < 32 || hash.length > 64) return null;
  return { log2N, r, p, salt, hash };
}

export async function verifyAdminPassword(password: string, parsed: ParsedPasswordHash): Promise<boolean> {
  if (!password || password.length > MAX_ADMIN_PASSWORD_LENGTH) return false;
  const candidate = await scryptAsync(password, parsed.salt, parsed, parsed.hash.length);
  return timingSafeEqual(candidate, parsed.hash);
}
