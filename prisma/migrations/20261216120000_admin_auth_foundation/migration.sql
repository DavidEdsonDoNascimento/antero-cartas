-- Painel administrativo, etapa 1: sessões e trilha de auditoria.
--
-- Aditiva e retrocompatível de propósito:
-- - só duas tabelas NOVAS; nenhuma tabela existente é alterada e nenhuma
--   linha é reescrita;
-- - a imagem anterior a esta migration continua funcionando: ela não conhece
--   estas tabelas e simplesmente não as lê;
-- - nenhum segredo é gravado: AdminSession guarda só o SHA-256 do token do
--   cookie, e AdminAuditLog nunca guarda senha, código TOTP, token nem IP em
--   claro (ver comentários em prisma/schema.prisma).

-- CreateTable
CREATE TABLE "AdminSession" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "totpStep" INTEGER NOT NULL,
    "credentialTag" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedReason" TEXT,

    CONSTRAINT "AdminSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminAuditLog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action" TEXT NOT NULL,
    "sessionId" TEXT,
    "clientKey" TEXT,
    "targetType" TEXT,
    "targetId" TEXT,
    "metadata" JSONB,

    CONSTRAINT "AdminAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AdminSession_tokenHash_key" ON "AdminSession"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "AdminSession_totpStep_key" ON "AdminSession"("totpStep");

-- CreateIndex
CREATE INDEX "AdminAuditLog_action_createdAt_idx" ON "AdminAuditLog"("action", "createdAt");

-- CreateIndex
CREATE INDEX "AdminAuditLog_clientKey_action_createdAt_idx" ON "AdminAuditLog"("clientKey", "action", "createdAt");

