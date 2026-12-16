import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import type { AdminConfig } from "@/server/admin/config";
import { isMaintenanceMode } from "@/server/maintenance";

/**
 * Sessões do painel administrativo, persistidas no PostgreSQL.
 *
 * - O cookie carrega um token aleatório de 256 bits; o banco guarda só o
 *   SHA-256 dele (mesmo princípio do token de edição, D30).
 * - Expira por tempo absoluto (`expiresAt`) e por inatividade (`lastSeenAt`).
 * - Revogada no logout, em "encerrar todas" e, implicitamente, quando as
 *   credenciais do ambiente mudam (`credentialTag`).
 */

export const SESSION_ABSOLUTE_MS = 12 * 60 * 60 * 1000;
export const SESSION_IDLE_MS = 2 * 60 * 60 * 1000;
/** `lastSeenAt` só é regravado depois disto, para não escrever a cada clique. */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export interface AdminSessionInfo {
  id: string;
  createdAt: Date;
  expiresAt: Date;
  /** Quando a sessão expira se ficar parada a partir de agora. */
  idleExpiresAt: Date;
}

type Db = typeof prisma | Prisma.TransactionClient;

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// --- Cookie ----------------------------------------------------------------

/** `__Host-` exige `Secure`, então só é usado quando o cookie é seguro. */
export function sessionCookieName(secure: boolean): string {
  return secure ? "__Host-antero_admin" : "antero_admin";
}

/**
 * `HttpOnly` (o JavaScript da página nunca lê o token), `SameSite=Strict`
 * (nenhum site de fora envia o cookie, nem em navegação), `Path=/` (as APIs
 * ficam em `/api/admin`) e sem `Domain`.
 */
export function buildSessionCookie(token: string, expiresAt: Date, secure: boolean, now: Date): string {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));
  return [
    `${sessionCookieName(secure)}=${token}`,
    "Path=/",
    `Max-Age=${maxAge}`,
    "HttpOnly",
    "SameSite=Strict",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

export function buildClearedSessionCookie(secure: boolean): string {
  return [
    `${sessionCookieName(secure)}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly",
    "SameSite=Strict",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

/** Token do cabeçalho `Cookie` de um Route Handler. */
export function readSessionTokenFromHeader(cookieHeader: string | null, secure: boolean): string | null {
  if (!cookieHeader) return null;
  const name = sessionCookieName(secure);
  for (const part of cookieHeader.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim() || null;
  }
  return null;
}

// --- Banco -----------------------------------------------------------------

export async function createAdminSession(
  db: Db,
  input: { totpStep: number; credentialTag: string; now: Date },
): Promise<{ token: string; id: string; expiresAt: Date }> {
  const token = generateSessionToken();
  const expiresAt = new Date(input.now.getTime() + SESSION_ABSOLUTE_MS);
  const session = await db.adminSession.create({
    data: {
      tokenHash: hashSessionToken(token),
      totpStep: input.totpStep,
      credentialTag: input.credentialTag,
      createdAt: input.now,
      lastSeenAt: input.now,
      expiresAt,
    },
    select: { id: true },
  });
  return { token, id: session.id, expiresAt };
}

/**
 * Sessão válida para o token, ou `null`: token malformado ou desconhecido
 * (cookie adulterado), revogada, expirada (absoluta ou por inatividade), ou
 * aberta com credenciais que não são mais as do ambiente.
 */
export async function validateAdminSession(
  token: string | null | undefined,
  config: AdminConfig,
  now: Date = new Date(),
): Promise<AdminSessionInfo | null> {
  if (!token || !TOKEN_RE.test(token)) return null;

  const session = await prisma.adminSession.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    select: {
      id: true,
      createdAt: true,
      lastSeenAt: true,
      expiresAt: true,
      revokedAt: true,
      credentialTag: true,
    },
  });
  if (!session) return null;
  if (session.revokedAt) return null;
  if (session.credentialTag !== config.credentialTag) return null;
  if (session.expiresAt.getTime() <= now.getTime()) return null;
  if (now.getTime() - session.lastSeenAt.getTime() >= SESSION_IDLE_MS) return null;

  let lastSeenAt = session.lastSeenAt;
  if (now.getTime() - lastSeenAt.getTime() >= TOUCH_INTERVAL_MS && !isMaintenanceMode()) {
    // Melhor esforço: uma falha aqui não derruba a navegação; no pior caso a
    // sessão expira por inatividade alguns minutos antes.
    try {
      await prisma.adminSession.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { lastSeenAt: now },
      });
      lastSeenAt = now;
    } catch (err) {
      console.error("[admin] falha ao registrar atividade da sessão", err);
    }
  }

  const idleExpiresAt = new Date(
    Math.min(lastSeenAt.getTime() + SESSION_IDLE_MS, session.expiresAt.getTime()),
  );
  return { id: session.id, createdAt: session.createdAt, expiresAt: session.expiresAt, idleExpiresAt };
}

export async function revokeAdminSession(db: Db, id: string, reason: string, now: Date): Promise<boolean> {
  const { count } = await db.adminSession.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: now, revokedReason: reason },
  });
  return count > 0;
}

export async function revokeAllAdminSessions(db: Db, reason: string, now: Date): Promise<number> {
  const { count } = await db.adminSession.updateMany({
    where: { revokedAt: null },
    data: { revokedAt: now, revokedReason: reason },
  });
  return count;
}
