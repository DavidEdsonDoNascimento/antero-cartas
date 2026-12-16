import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Trilha de auditoria do painel. Registra o QUE aconteceu, nunca os valores
 * secretos envolvidos: sem senha, e-mail digitado, token de sessão, IP em
 * claro ou conteúdo de cartinha. `metadata` aceita só valores simples.
 */

export type AdminAuditAction =
  | "login_success"
  | "login_failed"
  | "login_blocked"
  | "logout"
  | "sessions_revoked"
  | "plan_price_changed"
  | "plan_price_change_rejected";

/** Motivos atuais. Registros antigos (etapa 1) podem ter `invalid_totp` e afins. */
export type LoginFailureReason = "invalid_email" | "invalid_password" | "invalid_email_and_password";

type Db = typeof prisma | Prisma.TransactionClient;

export interface AdminAuditEntry {
  action: AdminAuditAction;
  sessionId?: string | null;
  clientKey?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
  createdAt?: Date;
}

export async function recordAdminAudit(entry: AdminAuditEntry, db: Db = prisma): Promise<void> {
  await db.adminAuditLog.create({
    data: {
      action: entry.action,
      sessionId: entry.sessionId ?? null,
      clientKey: entry.clientKey ?? null,
      targetType: entry.targetType ?? null,
      targetId: entry.targetId ?? null,
      ...(entry.metadata ? { metadata: entry.metadata } : {}),
      ...(entry.createdAt ? { createdAt: entry.createdAt } : {}),
    },
  });
}
