-- Painel administrativo, etapa 3: preços dos planos versionados (docs/0013).
--
-- Aditiva e retrocompatível de propósito:
-- - uma tabela NOVA (`PlanPrice`) e uma coluna NOVA e opcional em `Order`
--   (`planPriceId`); nenhuma linha existente é reescrita;
-- - NENHUM preço é inserido aqui: enquanto não houver versão cadastrada no
--   painel, o servidor continua cobrando o preço da configuração
--   (PLAN_*_PRICE), exatamente como antes desta migration;
-- - a imagem anterior continua funcionando: ela não conhece a tabela nem a
--   coluna (que aceita NULL) e simplesmente não as usa.

-- CreateTable
CREATE TABLE "PlanPrice" (
    "id" TEXT NOT NULL,
    "planType" "PlanType" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBySessionId" TEXT,

    CONSTRAINT "PlanPrice_pkey" PRIMARY KEY ("id"),
    -- Defesa em profundidade (o servidor já valida limites): valor e versão
    -- sempre positivos. O Prisma não modela CHECK e não o remove.
    CONSTRAINT "PlanPrice_amountCents_positive" CHECK ("amountCents" > 0),
    CONSTRAINT "PlanPrice_version_positive" CHECK ("version" > 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "PlanPrice_planType_version_key" ON "PlanPrice"("planType", "version");

-- AlterTable
ALTER TABLE "Order" ADD COLUMN "planPriceId" TEXT;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_planPriceId_fkey" FOREIGN KEY ("planPriceId") REFERENCES "PlanPrice"("id") ON DELETE SET NULL ON UPDATE CASCADE;
