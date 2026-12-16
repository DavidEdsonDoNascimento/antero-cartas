import { prisma } from "@/lib/db";
import { createInMemoryRateLimiter } from "@/lib/rateLimit";
import { Prisma } from "@/generated/prisma/client";
import { deriveClientKey, getAdminConfig, type AdminConfig } from "@/server/admin/config";
import { recordAdminAudit, type LoginFailureReason } from "@/server/admin/audit";
import { verifyAdminPassword } from "@/server/admin/password";
import { matchTotpStep } from "@/server/admin/totp";
import { createAdminSession, revokeAdminSession, revokeAllAdminSessions } from "@/server/admin/session";

/**
 * Proteção contra tentativas repetidas, em camadas:
 *
 * 1. **Por cliente, no banco** (`AdminAuditLog`, vale entre reinícios): 5
 *    falhas de qualquer tipo em 15 min bloqueiam aquele cliente (HMAC do IP,
 *    IPv6 por /64 — ver `clientIpFromRequest`).
 * 2. **Global, só com a senha correta**: 5 falhas em 15 min em que a senha
 *    estava CERTA e o código errado (ou reutilizado) bloqueiam qualquer login.
 *    Só quem conhece a senha consegue disparar isto — um terceiro sem ela não
 *    tranca o administrador para fora. Disparou: é sinal de senha vazada, o
 *    servidor registra um alerta e a saída é trocar as credenciais (docs/0012).
 *    Não existe bloqueio global por senha errada: era trivial de explorar
 *    (bastavam alguns IPs para trancar o painel indefinidamente), e o que
 *    protege a senha é o tamanho dela (≥ 16 caracteres) + scrypt.
 * 3. **Por cliente, em memória** (`src/lib/rateLimit.ts`, por instância):
 *    corta rajadas antes de qualquer consulta ou escrita no banco.
 * 4. **Teto de verificações simultâneas**: scrypt usa 32 MiB e roda no pool
 *    de threads do Node, o mesmo que lê as fotos do disco. Uma rajada de logins
 *    deixaria o site público lento; acima do teto, a tentativa é recusada sem
 *    calcular nada.
 *
 * Tentativas recusadas por bloqueio não contam como falha: o bloqueio termina
 * 15 minutos depois das falhas, e insistir durante ele não o prolonga.
 */
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_MAX_FAILURES_PER_CLIENT = 5;
export const LOGIN_MAX_PASSWORD_CONFIRMED_FAILURES = 5;
const LOGIN_REQUESTS_PER_MINUTE = 10;
const MAX_CONCURRENT_VERIFICATIONS = 2;

/** Falhas em que a senha conferiu — só quem a conhece produz estas. */
const PASSWORD_CONFIRMED_REASONS: LoginFailureReason[] = ["invalid_totp", "totp_reused"];

let requestLimiter = createInMemoryRateLimiter(LOGIN_REQUESTS_PER_MINUTE, 60_000);
let verificationsInFlight = 0;

/** Só para testes: zera o limitador em memória entre cenários. */
export function resetAdminLoginMemoryLimits(): void {
  requestLimiter = createInMemoryRateLimiter(LOGIN_REQUESTS_PER_MINUTE, 60_000);
  verificationsInFlight = 0;
}

export type AdminLoginResult =
  | { ok: true; token: string; sessionId: string; expiresAt: Date }
  | { ok: false; reason: "unconfigured" | "blocked" | "invalid" };

export interface AdminLoginInput {
  password: string;
  code: string;
  /** IP do cliente como visto pelo servidor (vira HMAC antes de ser gravado). */
  ip: string | null;
}

function countPasswordConfirmedFailures(since: Date): Promise<number> {
  return prisma.adminAuditLog.count({
    where: {
      action: "login_failed",
      createdAt: { gt: since },
      OR: PASSWORD_CONFIRMED_REASONS.map((reason) => ({ metadata: { path: ["reason"], equals: reason } })),
    },
  });
}

async function isLoginBlocked(clientKey: string, now: Date): Promise<boolean> {
  const since = new Date(now.getTime() - LOGIN_WINDOW_MS);
  const [perClient, passwordConfirmed] = await Promise.all([
    prisma.adminAuditLog.count({
      where: { action: "login_failed", clientKey, createdAt: { gt: since } },
    }),
    countPasswordConfirmedFailures(since),
  ]);
  return (
    perClient >= LOGIN_MAX_FAILURES_PER_CLIENT || passwordConfirmed >= LOGIN_MAX_PASSWORD_CONFIRMED_FAILURES
  );
}

/** Registra a falha; se for a que fecha o bloqueio global, alerta no log do servidor. */
async function recordLoginFailure(clientKey: string, reason: LoginFailureReason, now: Date): Promise<void> {
  await recordAdminAudit({ action: "login_failed", clientKey, metadata: { reason }, createdAt: now });
  if (!PASSWORD_CONFIRMED_REASONS.includes(reason)) return;
  const count = await countPasswordConfirmedFailures(new Date(now.getTime() - LOGIN_WINDOW_MS));
  // `>=`: falhas simultâneas podem pular o número exato. Depois do bloqueio não
  // há novas verificações, então o alerta não se repete além dessas.
  if (count >= LOGIN_MAX_PASSWORD_CONFIRMED_FAILURES) {
    console.error(
      `[admin] ALERTA: ${count} tentativas com a senha administrativa CORRETA e código inválido em 15 min. ` +
        "Login bloqueado por 15 min. Se não foi você, a senha vazou: troque as credenciais (docs/0012 §7).",
    );
  }
}

function failureReason(passwordOk: boolean, totpOk: boolean): LoginFailureReason {
  if (!passwordOk && !totpOk) return "invalid_password_and_totp";
  return passwordOk ? "invalid_totp" : "invalid_password";
}

class TotpReusedError extends Error {}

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

  if (await isLoginBlocked(clientKey, now)) {
    await recordAdminAudit({ action: "login_blocked", clientKey, createdAt: now });
    return { ok: false, reason: "blocked" };
  }

  if (verificationsInFlight >= MAX_CONCURRENT_VERIFICATIONS) return { ok: false, reason: "blocked" };

  // Os dois fatores são sempre avaliados, para o tempo de resposta não dizer
  // qual deles falhou. A resposta ao cliente também não diz; só a auditoria.
  let passwordOk: boolean;
  verificationsInFlight++;
  try {
    passwordOk = await verifyAdminPassword(input.password, config.passwordHash);
  } finally {
    verificationsInFlight--;
  }
  const totpStep = matchTotpStep(config.totpSecret, input.code, now.getTime());

  if (!passwordOk || totpStep === null) {
    await recordLoginFailure(clientKey, failureReason(passwordOk, totpStep !== null), now);
    return { ok: false, reason: "invalid" };
  }

  try {
    const session = await prisma.$transaction(async (tx) => {
      // Um código só vale uma vez, e nunca depois de um mais novo já ter sido
      // usado. O `@unique` de `totpStep` fecha a corrida entre dois logins
      // simultâneos com o mesmo código: só um INSERT passa.
      const last = await tx.adminSession.findFirst({
        orderBy: { totpStep: "desc" },
        select: { totpStep: true },
      });
      if (last && last.totpStep >= totpStep) throw new TotpReusedError();

      const created = await createAdminSession(tx, {
        totpStep,
        credentialTag: config.credentialTag,
        now,
      });
      await recordAdminAudit(
        { action: "login_success", sessionId: created.id, clientKey, createdAt: now },
        tx,
      );
      return created;
    });
    return { ok: true, token: session.token, sessionId: session.id, expiresAt: session.expiresAt };
  } catch (err) {
    const reused =
      err instanceof TotpReusedError ||
      (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002");
    if (!reused) throw err;
    await recordLoginFailure(clientKey, "totp_reused", now);
    return { ok: false, reason: "invalid" };
  }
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
