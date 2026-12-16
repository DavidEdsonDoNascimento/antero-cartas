import { prisma } from "@/lib/db";
import { createInMemoryRateLimiter } from "@/lib/rateLimit";
import {
  adminEmailMatches,
  deriveClientKey,
  getAdminConfig,
  type AdminConfig,
} from "@/server/admin/config";
import { recordAdminAudit, type LoginFailureReason } from "@/server/admin/audit";
import { verifyAdminPassword } from "@/server/admin/password";
import { createAdminSession, revokeAdminSession, revokeAllAdminSessions } from "@/server/admin/session";

/**
 * Proteção contra tentativas repetidas, em camadas (docs/0012, D78):
 *
 * 1. **Por cliente, em memória** (`src/lib/rateLimit.ts`, por instância):
 *    10 tentativas/min cortam rajadas antes de qualquer consulta ao banco.
 * 2. **Por cliente, no banco** (`AdminAuditLog`, vale entre reinícios): 5
 *    falhas em 15 min bloqueiam aquele cliente (HMAC do IP, IPv6 por /64 —
 *    ver `clientIpFromRequest`). Um cliente só bloqueia a si mesmo.
 * 3. **Ataque distribuído: só alerta.** Com 30 ou mais falhas no total em
 *    15 min, o servidor registra um alerta no log (no máximo um por janela),
 *    sem bloquear ninguém. Não há bloqueio global: senhas erradas vindas de
 *    vários endereços trancariam o painel para o administrador, inclusive no
 *    primeiro acesso ou num computador novo. Contra muitos endereços, o que
 *    protege é a senha (≥ 16 caracteres + scrypt) somada aos limites 1, 2 e 4;
 *    um filtro na borda (Traefik) fica como reforço futuro (docs/0012 §9).
 * 4. **Teto de verificações simultâneas**: scrypt usa 32 MiB e roda no pool
 *    de threads do Node, o mesmo que lê as fotos do disco. Acima do teto, a
 *    tentativa é recusada sem calcular nada, e o site público não fica lento.
 *
 * Tentativas recusadas por bloqueio não contam como falha: o bloqueio termina
 * 15 minutos depois das falhas, e insistir durante ele não o prolonga.
 */
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_MAX_FAILURES_PER_CLIENT = 5;
export const LOGIN_ATTACK_THRESHOLD = 30;
const LOGIN_REQUESTS_PER_MINUTE = 10;
const MAX_CONCURRENT_VERIFICATIONS = 2;
/** Alerta de ataque no log: no máximo um por janela, por instância. */
const ATTACK_ALERT_INTERVAL_MS = LOGIN_WINDOW_MS;

let requestLimiter = createInMemoryRateLimiter(LOGIN_REQUESTS_PER_MINUTE, 60_000);
let verificationsInFlight = 0;
let lastAttackAlertAt = 0;

/** Só para testes: zera os limites em memória entre cenários. */
export function resetAdminLoginMemoryLimits(): void {
  requestLimiter = createInMemoryRateLimiter(LOGIN_REQUESTS_PER_MINUTE, 60_000);
  verificationsInFlight = 0;
  lastAttackAlertAt = 0;
}

export type AdminLoginResult =
  | { ok: true; token: string; sessionId: string; expiresAt: Date }
  | { ok: false; reason: "unconfigured" | "blocked" | "invalid" };

export interface AdminLoginInput {
  email: string;
  password: string;
  /** IP do cliente como visto pelo servidor (vira HMAC antes de ser gravado). */
  ip: string | null;
}

/** Bloqueio só por cliente: um cliente nunca bloqueia outro. */
async function isClientBlocked(clientKey: string, now: Date): Promise<boolean> {
  const failures = await prisma.adminAuditLog.count({
    where: { action: "login_failed", clientKey, createdAt: { gt: new Date(now.getTime() - LOGIN_WINDOW_MS) } },
  });
  return failures >= LOGIN_MAX_FAILURES_PER_CLIENT;
}

/**
 * Depois de gravar uma falha: se o total da janela chegou ao limiar, alerta
 * no log (no máximo um por janela, por instância). Não bloqueia nada.
 */
async function alertOnAttack(now: Date): Promise<void> {
  if (now.getTime() - lastAttackAlertAt < ATTACK_ALERT_INTERVAL_MS) return;
  const failures = await prisma.adminAuditLog.count({
    where: { action: "login_failed", createdAt: { gt: new Date(now.getTime() - LOGIN_WINDOW_MS) } },
  });
  if (failures < LOGIN_ATTACK_THRESHOLD) return;
  lastAttackAlertAt = now.getTime();
  console.error(
    `[admin] ALERTA: ${failures} tentativas de login inválidas em 15 min. ` +
      "Nada foi bloqueado além dos clientes que erraram. Confira se a senha é longa e única; " +
      "se puder ter vazado, troque-a (docs/0012 §7).",
  );
}

function failureReason(emailOk: boolean, passwordOk: boolean): LoginFailureReason {
  if (!emailOk && !passwordOk) return "invalid_email_and_password";
  return emailOk ? "invalid_password" : "invalid_email";
}

export async function loginAdmin(
  input: AdminLoginInput,
  now: Date = new Date(),
  config: AdminConfig | null = getAdminConfig(),
): Promise<AdminLoginResult> {
  // Sem configuração não há o que verificar — e nada é gravado.
  if (!config) return { ok: false, reason: "unconfigured" };

  const clientKey = deriveClientKey(config, input.ip);

  // Rajada do mesmo cliente: recusada antes de tocar no banco.
  if (!requestLimiter.check(clientKey).allowed) return { ok: false, reason: "blocked" };

  if (await isClientBlocked(clientKey, now)) {
    await recordAdminAudit({ action: "login_blocked", clientKey, createdAt: now });
    return { ok: false, reason: "blocked" };
  }

  if (verificationsInFlight >= MAX_CONCURRENT_VERIFICATIONS) return { ok: false, reason: "blocked" };

  // A senha é sempre verificada, mesmo com o e-mail errado, para o tempo de
  // resposta não dizer se o e-mail é o da conta. A resposta ao cliente também
  // não diz qual dos dois falhou; só a auditoria (que não grava o e-mail).
  const emailOk = adminEmailMatches(config, input.email);
  let passwordOk: boolean;
  verificationsInFlight++;
  try {
    passwordOk = await verifyAdminPassword(input.password, config.passwordHash);
  } finally {
    verificationsInFlight--;
  }

  if (!emailOk || !passwordOk) {
    await recordAdminAudit({
      action: "login_failed",
      clientKey,
      metadata: { reason: failureReason(emailOk, passwordOk) },
      createdAt: now,
    });
    await alertOnAttack(now);
    return { ok: false, reason: "invalid" };
  }

  const session = await prisma.$transaction(async (tx) => {
    const created = await createAdminSession(tx, { credentialTag: config.credentialTag, now });
    await recordAdminAudit({ action: "login_success", sessionId: created.id, clientKey, createdAt: now }, tx);
    return created;
  });
  return { ok: true, token: session.token, sessionId: session.id, expiresAt: session.expiresAt };
}

export async function logoutAdmin(sessionId: string, now: Date = new Date()): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await revokeAdminSession(tx, sessionId, "logout", now);
    await recordAdminAudit({ action: "logout", sessionId, createdAt: now }, tx);
  });
}

/** Encerra todas as sessões abertas (inclusive a atual). Devolve quantas eram. */
export async function revokeAllAdminSessionsAudited(
  bySessionId: string,
  now: Date = new Date(),
): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const count = await revokeAllAdminSessions(tx, "revoke_all", now);
    await recordAdminAudit(
      { action: "sessions_revoked", sessionId: bySessionId, metadata: { count }, createdAt: now },
      tx,
    );
    return count;
  });
}
