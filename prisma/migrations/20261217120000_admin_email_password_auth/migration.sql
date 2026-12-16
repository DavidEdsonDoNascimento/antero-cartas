-- Painel administrativo: login por e-mail e senha (D78) substitui senha + TOTP.
--
-- Só relaxa uma restrição; nenhum dado é apagado ou reescrito:
-- - "AdminSession"."totpStep" deixa de ser obrigatório, porque logins novos
--   não têm mais passo TOTP. A coluna e o índice único ficam (vários NULL são
--   permitidos num índice único do PostgreSQL);
-- - a imagem anterior continua funcionando durante o deploy e num rollback:
--   ela segue gravando a coluna;
-- - operação só de catálogo, instantânea; toca apenas a tabela do painel.
--
-- As sessões abertas no esquema anterior deixam de valer pela aplicação
-- (impressão de credenciais v2, src/server/admin/config.ts), não por SQL.

-- AlterTable
ALTER TABLE "AdminSession" ALTER COLUMN "totpStep" DROP NOT NULL;
