# 0006 — Runbook de Produção · Antero Cartas

> Em construção durante a Fase 2.5 (task 011). Seções marcadas **(pendente)**
> serão completadas nas Etapas 4–6, depois do deploy real na Vercel.

---

## 1. Ambientes

| Ambiente | Onde roda | Banco | Storage | Como sobe |
|---|---|---|---|---|
| **Local (dev)** | sua máquina | Supabase local (Docker, `pnpm exec supabase start`) | Supabase Storage local | `pnpm dev` |
| **Produção** | Vercel | Projeto remoto `antero-cartas` (Supabase hospedado) | Bucket `cart-media` do mesmo projeto | deploy da Vercel a partir do branch de produção |
| **Preview** | Vercel (PRs/branches) | **nenhum** — sem credenciais de banco/storage de produção | — | deploy automático da Vercel |

Não existe ambiente de **staging** remoto nesta fase — decisão consciente
(seção 2.1 da task 011): o plano gratuito do Supabase comporta só dois
projetos ativos (`antero-atendimentos` e `antero-cartas`), sem espaço para um
terceiro. O Preview da Vercel cobre parte do papel de staging (valida build e
páginas estáticas), mas **nunca escreve em produção** — ver seção 3 abaixo.

## 2. Ambiente local — runbook

### Pré-requisitos
- Docker Desktop instalado e **em execução** (`docker info` deve responder).
- Node e **pnpm** — gerenciador oficial do projeto, versão fixada em
  `packageManager` no `package.json`. Não use npm nem yarn: um segundo
  lockfile quebra a reprodutibilidade e a detecção da Vercel.

### Comandos
```bash
pnpm install                 # se necessário
pnpm exec supabase start          # sobe Postgres + Storage + Studio locais (Docker)
pnpm exec supabase status         # confere URLs/portas
pnpm db:migrate          # aplica as migrations do Prisma no banco local
pnpm storage:setup       # cria o bucket cart-media local (idempotente)
pnpm db:seed             # dados fictícios (opcional)
pnpm dev                 # http://localhost:3000
```

Para recriar o banco local do zero:
```bash
pnpm supabase:reset      # supabase db reset — apaga e recria o Postgres local
pnpm db:migrate          # reaplica as migrations do Prisma
pnpm storage:setup       # recria o bucket (reset também limpa o storage)
pnpm db:seed             # opcional
```

Para parar tudo:
```bash
pnpm supabase:stop
```

### Portas locais (padrão do Supabase CLI, ver `supabase/config.toml`)
- API/Storage: `http://127.0.0.1:54321`
- Postgres: `127.0.0.1:54322`
- Studio (inspecionar dados visualmente): `http://127.0.0.1:54323`
- Inbucket/e-mail de teste: `http://127.0.0.1:54324` (não usado — o projeto usa e-mail mock próprio, não Supabase Auth e-mails)

Serviços **desativados** de propósito no `config.toml` (o produto não usa):
Auth, Realtime, Edge Functions, pooler local, analytics interno do Supabase.

### Testes
```bash
pnpm test                       # unitários, sem banco
RUN_DB_TESTS=true pnpm test      # inclui os 7 testes de integração (usa o Postgres local)
```

### Problemas comuns
- **`supabase start` falha com erro de pipe do Docker**: Docker Desktop não
  está rodando. Abra o Docker Desktop e espere o ícone ficar "Running" antes
  de tentar de novo.
- **Porta em uso**: pare qualquer outro Postgres/serviço local nas portas
  54321–54329, ou rode `pnpm supabase:stop` antes de `start` de novo.
- **Bucket "não existe" depois de um `db reset`**: esperado — o reset apaga
  os metadados do storage também. Rode `pnpm storage:setup` de novo.

## 3. Separação de ambientes na Vercel

| Variável de ambiente da Vercel | Development | Preview | Production |
|---|---|---|---|
| `APP_ENV` | (não se aplica — só existe local) | **ausente** | `production` |
| `DATABASE_URL` / `DIRECT_URL` | — | **ausente** (proposital) | conexão do projeto remoto `antero-cartas` |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | — | **ausente** | do projeto remoto |
| `STORAGE_PROVIDER` | — | — | `supabase` |
| `ALLOW_MOCK_PAYMENT_CONFIRMATION` | — | — | `false` |
| `NEXT_PUBLIC_ALLOW_MOCK_PAYMENT_CONFIRMATION` | — | — | **ausente** (equivale a `false` — ver incidente de 2026-07-24 abaixo) |
| `DEV_EMAILS_ENABLED` | — | — | `false` |
| `NEXT_PUBLIC_SITE_URL` | — | URL de preview gerada pela Vercel | `https://antero-cartas.vercel.app` (temporária — trocar para `https://cartas.anterosistemas.com.br` quando o domínio for configurado, etapa 4 da continuação) |

**Decisão (task 7.6):** em vez de um banco de staging separado (que não
existe), o ambiente **Preview simplesmente não recebe nenhuma credencial de
produção**. Sem `DATABASE_URL`, qualquer rota que tente falar com o Prisma
falha com um erro de conexão claro — não há como escrever em produção por
engano a partir de um Preview. Isso cobre as páginas que não dependem de
banco (`/`, `/termos`, `/privacidade`) normalmente; páginas/rotas que
dependem do backend (`/criar`, `/api/*`, `/c/[slug]`) **não funcionam em
Preview** nesta fase — limitação aceita conscientemente, documentada aqui.

**Configurado na Etapa 4** (2026-07-24): projeto `antero-cartas` criado e
vinculado ao repositório na Vercel, 18 variáveis de Production configuradas
via CLI, Preview/Development confirmados vazios (`vercel env ls`).

### Incidente (2026-07-24): checkout travava em "Confirmando seu pagamento…"

No smoke test manual do primeiro deploy, o botão "Simular pagamento aprovado"
aparecia no checkout de produção mesmo com `ALLOW_MOCK_PAYMENT_CONFIRMATION=false`
— o servidor sempre bloqueou a confirmação (403 `mock_disabled`), mas o
front-end não sabia disso e ficava preso indefinidamente em "Confirmando seu
pagamento…" depois do clique. Causa e correção completas em
`docs/0005_ChangeLog.md` (entrada "[Fase 2.5] — Checkout travava..."). Resumo:
adicionada `NEXT_PUBLIC_ALLOW_MOCK_PAYMENT_CONFIRMATION` (fail-closed, espelho
de `ALLOW_MOCK_PAYMENT_CONFIRMATION`) para o front decidir se mostra o painel
de simulação, e um estado terminal (`pending_timeout`) na tela de confirmação
para nunca mais ficar presa em loading. **Não definir esta variável em
Production** — a ausência é o comportamento correto (oculta o botão).

## 4. Backup

### O que existe hoje
- **Schema**: versionado em `prisma/migrations/` (git) — sempre reproduzível.
- **Dados**: só no Postgres gerenciado do Supabase (projeto `antero-cartas`).
  O plano gratuito do Supabase **não inclui backup automático diário** (esse
  recurso é do plano Pro). Ou seja: hoje, **não existe backup dos dados de
  produção além do próprio banco em si** — se o projeto for apagado ou
  corrompido, os dados de pedidos/cartas reais seriam perdidos.
- **Arquivos do bucket**: mesma situação — sem backup automático no plano
  gratuito.
- **Configuração do bucket**: versionada em `scripts/setupStorageBucket.ts`
  (reproduzível — recriar o bucket com a config correta não depende de memória).

### O que é possível fazer manualmente (plano gratuito, sem custo)
- **Dump lógico do banco** via `pg_dump` contra a `DIRECT_URL` (conexão
  direta, sem pooler) — comando de referência (não executado nesta auditoria,
  é responsabilidade operacional, não parte do código):
  ```bash
  pg_dump "$DIRECT_URL" --no-owner --no-acl -f backup-antero-cartas-$(date +%Y%m%d).sql
  ```
  Requer `pg_dump` instalado localmente (client do Postgres) e deve ser
  guardado fora do repositório (nunca versionado — contém dados reais de
  clientes a partir do momento em que houver vendas de verdade).
- **Frequência recomendada**: antes de qualquer migration em produção, e
  periodicamente depois que houver vendas reais (ex.: diário, via cron
  externo) — decisão de operação, não implementada nesta fase (sem
  contratar serviço pago, conforme restrição da task).

### Limitação registrada
Não existe hoje backup automático nem testado/verificado. **Não afirmamos que
backup "existe" além do procedimento manual acima** — é uma dívida técnica
conhecida, aceitável nesta fase por não haver ainda vendas reais (só dados de
teste no banco), mas deve ser revisitada antes de crescer o volume de dados
reais (ver `docs/tasks/010_diagnostico_e_roadmap.md`, seção de escalabilidade).

## 5. Limpeza de dados de teste no banco remoto

### Auditoria (2026-07-24, somente leitura — nada removido)

O banco remoto (`antero-cartas`) tem hoje **17 cartas, 8 pedidos, 5 e-mails**.
Como a Fase 3 (pagamento real) ainda não existe, **100% desses pedidos têm
`provider: "mock"`** — ou seja, nenhum é venda real por definição. Nenhum
CPF/telefone real encontrado; e-mails são `@seed.local` (dados fictícios do
seed) ou um Gmail pessoal usado nos testes manuais das tasks 007/008.

**Achado adicional:** 12 das 18 fotos no banco remoto têm URL relativa
(`/api/media/carts/...`), formato do storage em **disco local** — persistida
antes da troca para Supabase Storage (D39). Essas fotos **não abrem em
produção** (disco efêmero/inexistente no ambiente atual): são imagens
quebradas em cartas de teste antigas. Reforça que essas cartas devem ser
removidas antes do lançamento, não só por privacidade mas por estarem com
dado quebrado.

### Candidatos a remoção (revise antes de autorizar)

| Cart ID | slug | criado em | observação |
|---|---|---|---|
| `cmrwk3u4h00008cunmkdvy0qr` | seed-demonstracao | 2026-07-22 | seed — recriado a cada `db:seed` |
| `cmrwk3uab00018cun46g2dmcj` | (rascunho) | 2026-07-22 | seed |
| `cmrwk3ug600028cunlq46gvy8` | seed-expirada | 2026-07-22 | seed — recriado a cada `db:seed` |
| `cmrwk561w000010un3dzcrxf4` | (rascunho) | 2026-07-22 | teste manual |
| `cmrwk7b5y000110unxe2ylpqu` | una4kti2qr8tcugfb34zsyvjxp | 2026-07-22 | teste manual — foto com URL quebrada |
| `cmrwkmuyg0000u4unhdztvfhx` | (rascunho) | 2026-07-22 | teste manual — fotos com URL quebrada |
| `cmrwkmuyr0001u4unqrdrbmx5` | 5uwr725gqw6auef752maz36ngg | 2026-07-22 | teste manual — fotos com URL quebrada |
| `cmrwl9t1h0000cgun86x5g8bq` | (rascunho) | 2026-07-22 | teste manual |
| `cmrwl9tdu0001cgun15gxhgnc` | dv75nb24uf3q7j8wwk64i2iter | 2026-07-22 | teste manual — fotos com URL quebrada |
| `cmrxing0j0000ekunsfsvt8a0` | (rascunho) | 2026-07-23 | teste manual (task 008) |
| `cmrxing0z0001ekungawo26wm` | 8xtim7pme6qek2sx78izujim9q | 2026-07-23 | teste manual (task 008) |
| `cmrxm0fz2000ugounlxz409s1` | (rascunho) | 2026-07-23 | teste manual |
| `cmrxm0ii7000vgoun4ts8w6tj` | (rascunho) | 2026-07-23 | teste manual |
| `cmrxm0twk000wgounktroy9sm` | 33ivbcdt3s5sv5v3qmr5yrqmfk | 2026-07-23 | teste manual (task 008) |
| `cmrxm5tmn0012gounphzphvku` | (rascunho) | 2026-07-23 | teste manual |
| `cmrxm5u660013gounkt7qylh3` | (rascunho) | 2026-07-23 | teste manual |
| `cmryxoiok0000wwun3yap29fr` | (rascunho) | 2026-07-24 | teste manual |

As duas primeiras (`seed-demonstracao`, `seed-expirada`) merecem uma decisão
à parte: são o dataset de demonstração da Fase 2 — se o produto quiser manter
um link de exemplo público em produção, elas **não** deveriam ser removidas,
e sim recriadas deliberadamente lá (ou nunca ter sido semeadas em produção,
ficando só em ambientes locais daqui para frente). Fica com você decidir.

### Como executar (só com sua autorização)

Script já preparado e testado (dry run) em `scripts/cleanupTestData.ts` — por
padrão só **lista** o que seria removido; exige `--confirm` para apagar de
verdade, e só aceita uma lista explícita de IDs (nunca um filtro genérico por
data/e-mail/provider, exatamente para não arriscar dado real no futuro).

```bash
# 1. Revisar (dry run, sem alterar nada):
pnpm exec tsx scripts/cleanupTestData.ts --env-file .env.production.reference \
  --cart-ids cmrwk3u4h00008cunmkdvy0qr,cmrwk3uab00018cun46g2dmcj,cmrwk3ug600028cunlq46gvy8,cmrwk561w000010un3dzcrxf4,cmrwk7b5y000110unxe2ylpqu,cmrwkmuyg0000u4unhdztvfhx,cmrwkmuyr0001u4unqrdrbmx5,cmrwl9t1h0000cgun86x5g8bq,cmrwl9tdu0001cgun15gxhgnc,cmrxing0j0000ekunsfsvt8a0,cmrxing0z0001ekungawo26wm,cmrxm0fz2000ugounlxz409s1,cmrxm0ii7000vgoun4ts8w6tj,cmrxm0twk000wgounktroy9sm,cmrxm5tmn0012gounphzphvku,cmrxm5u660013gounkt7qylh3,cmryxoiok0000wwun3yap29fr

# 2. Só depois de revisar e autorizar, repetir com --confirm.
```

**Nada foi executado.** Aguardando sua decisão sobre quais IDs remover (e se
os dois seeds ficam ou saem do remoto).

## 6. Estratégia de migration em produção

**Decisão (revisada em 2026-08-16): migrations versionadas são aplicadas
automaticamente no build de Production da Vercel.** Antes eram um passo
manual anterior ao deploy; a reversão foi paga com um incidente.

### Por que a decisão anterior foi revertida
O modelo manual funcionava enquanto alguém lembrasse dele. Em 2026-08-16 o
`POST /api/orders` passou a devolver **HTTP 500** em produção: o código da
Fase 3 tinha sido publicado, mas as cinco migrations posteriores ao `init`
nunca foram aplicadas ao banco. `Order.pixClaimedAt` não existia e o Prisma
respondia `P2022` em toda criação de pedido — no checkout, depois do
comprador preencher os dados.

A causa não foi um erro de julgamento pontual: era o próprio desenho. Um
passo manual obrigatório entre "código novo" e "schema novo" cria uma janela
em que a aplicação roda contra um banco incompatível, e a janela só fecha se
ninguém esquecer. Amarrar a migration ao build fecha a janela por
construção.

### O que o modelo automático faz — e o que continua sendo seu
`scripts/vercelProductionMigrate.mjs` roda como `prebuild`, antes de
`prisma generate` e de `next build`:
- aplica migrations **somente** quando `VERCEL_ENV=production` — Preview,
  development e build local não tocam o banco de produção;
- **falha o build** se `DATABASE_URL` ou `DIRECT_URL` estiverem ausentes ou
  vazias em Production, antes de qualquer conexão;
- roda `pnpm db:migrate:deploy` com `APP_ENV=production` e
  `ALLOW_PRISMA_CLI_PRODUCTION=true` (o guard do D49);
- usa a `DIRECT_URL` pela preferência já existente em `prisma.config.ts`
  (conexão direta, não o pooler);
- nunca imprime valor de variável — só o nome da que faltou.

As ressalvas da decisão original **continuam válidas** e agora são
responsabilidade sua no momento do deploy, não do script:
- **Falha no meio da migration**: o build falha e a Vercel mantém a versão
  anterior no ar, mas o banco já mudou. Confira o estado antes de tentar de
  novo — `migrate deploy` é idempotente e retomar é seguro, mas o diagnóstico
  não é automático.
- **Rollback**: reverter um deploy na Vercel **não** reverte uma migration
  aplicada. Continua exigindo passo consciente.
- **Migration arriscada** (remover coluna, mudar tipo): faça `pg_dump` antes
  (seção 4) e considere aplicar manualmente pelo procedimento abaixo, em vez
  de deixar para o build. Migrations puramente aditivas não precisam disso.
- **Builds concorrentes**: dois deploys de produção próximos rodariam
  `migrate deploy` em paralelo; o Prisma protege com lock a nível de banco.

### Aplicação manual (emergência e migration arriscada)
O procedimento manual não foi removido — ele continua sendo a saída quando
você precisa aplicar antes do deploy, ou aplicar sem publicar código:

1. Rode a migration contra produção definindo as credenciais **só para aquele
   comando** (nunca em `.env.local`):
   ```bash
   # bash — variáveis só para este comando (não persistem no shell)
   DATABASE_URL="<DATABASE_URL de .env.production.reference>" \
   DIRECT_URL="<DIRECT_URL de .env.production.reference>" \
   APP_ENV=production ALLOW_PRISMA_CLI_PRODUCTION=true \
   pnpm db:migrate:deploy
   ```
   ```powershell
   # PowerShell — equivalente
   $env:DATABASE_URL = "<DATABASE_URL de .env.production.reference>"
   $env:DIRECT_URL = "<DIRECT_URL de .env.production.reference>"
   $env:APP_ENV = "production"
   $env:ALLOW_PRISMA_CLI_PRODUCTION = "true"
   pnpm db:migrate:deploy
   ```
   As duas variáveis de confirmação (`APP_ENV`/`ALLOW_PRISMA_CLI_PRODUCTION`)
   são exigidas por `prisma.config.ts` (D49) — sem elas o comando recusa
   rodar. `dotenv` não sobrescreve variáveis já definidas no shell, então
   isso funciona mesmo com `.env.local` apontando para o Supabase local.
2. Só depois de a migration ser aplicada com sucesso, faça o deploy do
   código (push no branch de produção / promover o deploy na Vercel).
3. Para uma migration considerada arriscada (remover coluna, mudar tipo),
   faça um `pg_dump` antes (seção 4) — nunca em migrations puramente aditivas.

### Build Command da Vercel
**Continua o padrão da plataforma, sem customização no painel.** Sem Build
Command sobrescrito, a Vercel executa o script `build` do `package.json`, e
tanto pnpm quanto npm disparam o `prebuild` antes dele. Toda a lógica fica
versionada no repositório — nada depende de configuração do painel, que não
aparece em code review nem em histórico de Git.

A cadeia efetiva em Production é:

```
pnpm install                      → postinstall: prisma generate
pnpm build
  └─ prebuild                     → node scripts/vercelProductionMigrate.mjs
                                     (migrations, só se VERCEL_ENV=production)
                                  → prisma generate
  └─ build                        → next build
```

`prisma generate` aparece **duas vezes de propósito**: o `postinstall` é
pulado pelo pnpm sempre que o `node_modules` já satisfaz o lockfile (cache de
build restaurado), e nesse caso `src/generated/prisma` — que é gitignorado e
não faz parte do cache — nunca seria criado. O `prebuild` fecha esse buraco.
Rodar duas vezes custa ~60 ms e é idempotente: `generate` só lê
`schema.prisma`, nunca toca o banco (por isso é o único comando do Prisma CLI
isento do guard `APP_ENV`, ver D49).

**Não use um script `vercel-build`.** Ele teria precedência sobre `build`, e
o hook correspondente passaria a ser `prevercel-build` — o `prebuild` deixaria
de rodar silenciosamente, levando junto a migration e o `generate`.

## 6.1. Ciclo de uma tentativa de pagamento com cartão

Pix e cartão **não** compartilham o ciclo de tentativa, e a diferença é
deliberada. No Pix a cobrança é uma só: reapresentar a mesma chave devolve o
mesmo QR Code, para sempre. No cartão, uma recusa é um desfecho legítimo e o
comprador tem o direito de tentar outro cartão — que é uma operação
diferente, com token diferente, e exige chave nova. Uma chave permanente por
pedido impediria a segunda tentativa; nenhuma chave permite cobrança dupla.

Por isso a chave de idempotência do cartão pertence à **tentativa**,
identificada pela impressão (SHA-256) do token do cartão.

Colunas de controle em `Order` (migration
`20260817000857_phase3_card_attempt_claim`, aditiva):

| Coluna | Papel |
|---|---|
| `cardClaimedAt` | reserva atômica da tentativa; expira em `CARD_CLAIM_STALE_MS` (90 s) |
| `cardIdempotencyKey` | `X-Idempotency-Key` enviada ao Mercado Pago, gravada **antes** da chamada |
| `cardTokenFingerprint` | SHA-256 do token — nunca o token; só distingue "mesma tentativa" de "tentativa nova" |

Desfechos, todos em `claimCardAttempt`/`createCardPaymentAttempt`
(`src/server/orderService.ts`):

| Situação | O que acontece |
|---|---|
| Nenhuma tentativa em aberto | reserva + chave nova |
| Mesmo token reapresentado | reusa a MESMA chave (o provedor devolve a cobrança original) |
| Segunda chamada com reserva viva | **409** — provedor não é chamado |
| Cobrança já registrada e pedido `PENDING` | **409** — "aguarde a confirmação, não é preciso pagar de novo" |
| Recusa do cartão (`rejected`) | pedido vai a `FAILED`, reserva e chave descartadas → nova tentativa liberada |
| Recusa **determinística** do MP (4xx) | nada foi criado: libera tudo na hora para o comprador corrigir o cartão |
| Falha **ambígua** (timeout, 5xx, rede) | reserva e chave **preservadas** — é a diferença central em relação ao Pix |
| Aprovação | **nunca** aplicada aqui; quem marca `PAID` e publica é o webhook |

O ponto mais sutil é a falha ambígua. No Pix a reserva é liberada no `catch`,
porque reapresentar recupera a mesma cobrança. No cartão isso seria perigoso:
o navegador gera um token novo a cada submissão, então a tentativa seguinte
seria outra operação e cobraria de novo. A reserva fica viva justamente para
segurar essa janela até o webhook resolver o pedido, e expira sozinha em 90 s
para nunca prender o comprador de forma permanente.

**Aprovação nunca é gravada de forma síncrona**, mesmo quando o Mercado Pago
responde `approved` na hora. Marcar `PAID` aqui faria `shouldApplyTransition`
descartar o webhook depois (`current === next`), e a carta nunca seria
publicada.

## 7. Testes de upload — tamanhos de arquivo

Testado localmente (servidor Next local + Supabase Storage local),
2026-07-24, via requisições diretas à API `POST /api/carts/[id]/media`
(sem passar pela compressão do navegador — testa o **guard de tamanho do
servidor**, camada de defesa que existe independentemente da compressão do
cliente). Arquivos gerados sinteticamente (JPEG válido nos magic bytes,
inflado com marcadores COM) para atingir tamanhos exatos sem depender de
fotos reais.

| Tamanho enviado | Resultado | Status HTTP | Tempo |
|---|---|---|---|
| 5 MB | aceito, salvo no Storage local | 201 | ~1,1 s |
| 9,99 MB (limite − 200 B) | aceito | 201 | ~0,24 s |
| 10 MB (limite + 4 B) | rejeitado, mensagem clara | 400 | ~0,07 s |
| 10 MB + 1 B | rejeitado, mensagem clara | 400 | ~0,06 s |
| 15 MB | rejeitado, mensagem clara | 400 | ~0,11 s |

**Conclusão:** o guard de tamanho (`MAX_UPLOAD_BYTES`, `src/lib/limits.ts`,
10 MB) funciona corretamente no limite exato, rejeita rápido e sem erro
genérico. Como o cliente comprime antes de enviar (~150–400 KB por foto,
D41), o caminho normal nunca chega perto desse limite — este teste cobre o
caso de borda (compressão falhar/ser pulada), não o caminho feliz.

**Não testado nesta etapa** (precisa de navegador real ou dispositivo físico
— ver checklist manual no arquivo de handoff): tempo de compressão no
cliente, tempo de preview otimista, comportamento em rede móvel, e o **limite
de payload da função serverless da Vercel** (~4,5 MB por requisição) — só se
confirma depois do deploy real com um upload de fato passando pela Vercel.

---

## 8. Domínio e DNS — `cartas.anterosistemas.com.br`

### Situação atual (2026-07-29) — CONCLUÍDO

**O domínio está no ar e é a URL pública definitiva.** O registro CNAME foi
criado na Cloudflare, o certificado foi emitido pela Let's Encrypt e
`NEXT_PUBLIC_SITE_URL` em Production aponta para
`https://cartas.anterosistemas.com.br`.

O histórico abaixo fica registrado porque o mesmo procedimento vale para
qualquer domínio futuro.

O subdomínio foi **adicionado ao projeto `antero-cartas`** na Vercel, e a
propriedade do domínio já estava verificada (`anterosistemas.com.br` está na
mesma conta Vercel desde 2026-04-29).

Ponto de atenção descoberto nesta fase: o DNS de `anterosistemas.com.br`
**não** está na Vercel — os nameservers apontam para a **Cloudflare**
(`mustafa.ns.cloudflare.com`, `sarah.ns.cloudflare.com`). Os registros que
`vercel dns ls` mostra para esse domínio não são autoritativos e não têm
efeito nenhum. O apex e o `www` pertencem a outro projeto (`dnsistemas`) —
criar `cartas.` não conflita com eles.

### Registro a criar (na Cloudflare)

| Campo | Valor |
|---|---|
| Tipo | `CNAME` |
| Nome / Host | `cartas` |
| Destino / Target | `0d681018f5545bb0.vercel-dns-017.com` |
| TTL | Auto |
| Proxy (nuvem laranja) | **DESLIGADO** — "DNS only" (nuvem cinza) |

O proxy precisa ficar desligado: a própria Vercel devolve `disableProxy: true`
para este registro. Com o proxy da Cloudflare ligado, a emissão do certificado
pela Vercel falha.

Alternativa aceita pela Vercel, caso o CNAME não seja possível:
`A cartas -> 216.198.79.1` (secundário `64.29.17.1`).

### Depois que o DNS estiver criado

1. Confirmar propagação e emissão do certificado:

       pnpm dlx vercel domains inspect cartas.anterosistemas.com.br
       pnpm dlx vercel domains verify cartas.anterosistemas.com.br

2. Conferir o HTTPS de fato:

       curl -sI https://cartas.anterosistemas.com.br | head -1

3. Trocar a URL pública (Production apenas):

       pnpm dlx vercel env rm NEXT_PUBLIC_SITE_URL production
       printf 'https://cartas.anterosistemas.com.br' | pnpm dlx vercel env add NEXT_PUBLIC_SITE_URL production

4. Novo deploy — a URL é lida em build time:

       pnpm dlx vercel --prod

5. Revalidar canonical, `og:image`, `sitemap.xml` (as três URLs devem usar o
   domínio novo), compartilhamento por WhatsApp e QR Code.

**QR Codes gerados antes desta troca não são definitivos** — apontam para
`antero-cartas.vercel.app` e precisam ser regerados. Nenhuma carta paga foi
publicada até aqui (pagamento é Fase 3), então na prática não há QR Code
antigo em circulação.

### Como conferir o QR Code sem publicar nada

`scripts/checkQrDomain.ts` roda o mesmo caminho de código da publicação
(`buildPublicCartUrl` + `generateQrDataUrl`) e imprime a URL gerada, sem tocar
no banco:

    NEXT_PUBLIC_SITE_URL=https://cartas.anterosistemas.com.br APP_ENV=production \
      pnpm exec tsx scripts/checkQrDomain.ts seed-demonstracao

Validado em 2026-07-29 decodificando o PNG gerado: o QR Code contém
exatamente `https://cartas.anterosistemas.com.br/c/seed-demonstracao` — sem
`.vercel.app`, sem `localhost`, sem token e sem barra duplicada.

### Observação sobre o domínio `.vercel.app`

`antero-cartas.vercel.app` continua respondendo: é o alias padrão da
plataforma e aponta para o mesmo deployment. Isso não é problema — o que
importa é que **nenhuma URL gerada pela aplicação** o utiliza. Confirmado:
canonical, `og:url`, `og:image`, `twitter:image`, `sitemap.xml`, `robots.txt`,
o link de compartilhamento por WhatsApp e o QR Code usam todos o domínio
definitivo.

---

## 9. Sentry

**Configurado em Production desde 2026-07-29.** `NEXT_PUBLIC_SENTRY_DSN` foi
adicionada manualmente na Vercel (só em Production; Preview e Development
seguem com zero variáveis) e o redeploy que a embutiu no build já foi feito.

Sem DSN, `init` não é chamado, nenhuma requisição sai e a aplicação funciona
normalmente — continua valendo para desenvolvimento local (`.env.local` não
define nenhuma variável de Sentry, de propósito).

O DSN é público por natureza (vai no bundle do cliente) e só permite
**escrever** eventos — por isso o prefixo `NEXT_PUBLIC_` está correto e não
expõe segredo. `SENTRY_DSN` (sem prefixo) existe para o servidor usar um
projeto separado, se um dia fizer sentido; vazia, usa a mesma do cliente.

A CSP inclui o host do DSN em `connect-src` automaticamente (derivado da
variável no build) — confirmado em produção:
`https://o4511820149358592.ingest.us.sentry.io`.

**O que é sanitizado antes de sair** (`src/lib/sentryPrivacy.ts`): corpo da
requisição inteiro, cookies, query string, cabeçalhos fora da lista de
permitidos (`authorization` e `x-cart-edit-token` são removidos), URLs com
identificador privado (`/c/<slug>` vira `/c/[slug]`), e e-mail, CPF, telefone,
bearer e token longo em qualquer texto livre. Session Replay é desligado —
gravaria o texto da carta sendo digitado.

### Validação controlada (2026-07-29)

`scripts/sentryValidationEvent.ts` envia um único evento identificado
("Fase 2.5 — validação controlada do Sentry — production") usando a mesma
configuração de `src/lib/sentryOptions.ts`. Não é rota pública nem botão de
teste: script local, rodado manualmente, uma vez.

**Confirmado:** DSN, envio e sanitização funcionam ponta a ponta — o primeiro
evento chegou com `commit` e `origin=phase-2.5-validation` corretos, sem
nenhum dado pessoal ou segredo. Esse primeiro evento saiu com
`environment=local` por um bug do script (tag customizada duplicando o campo
nativo, que na verdade vem de `SENTRY_ENVIRONMENT` /
`APP_ENV`) — corrigido: o script agora reusa a mesma resolução de ambiente da
aplicação e **aborta** se `APP_ENV` não resolver para `production`.

**Pendente de confirmação:** os valores exatos do segundo evento (depois da
correção) — `environment=production`, `commit`, `origin` e `flushed` — ainda
não foram confirmados por você com dados reais (checklist recebido com campos
em branco). Não considerar esse item validado até confirmação explícita.

**Não comprovado, e não será forçado:** captura de um erro real originado no
runtime serverless da Vercel. O script roda localmente, então `server_name`
sempre mostra a máquina onde rodou, nunca a Vercel — isso é esperado, não é
falha. Só um erro real em produção comprovaria a captura pelo runtime; não
criar rota pública nem forçar erro em produção só para obter essa prova.

**Importante — nunca use `vercel env pull` para obter o DSN.** A Vercel CLI só
sabe entregar o valor escrevendo em arquivo; não existe modo somente-memória.
Para qualquer nova validação, copie o valor diretamente do painel da Vercel
(Project -> Settings -> Environment Variables -> Production -> revelar) e
cole apenas no comando local — nunca em `.env*`, log ou documentação.

---

## 10. Analytics

Vercel Web Analytics — gratuito no Hobby (50 mil eventos/mês), sem cookie,
sem credencial. O script é servido pela própria origem.

**Ativado em 2026-07-29** no painel (projeto -> Analytics -> Enable) e
validado ao vivo: os beacons de pageview chegam e a máscara de URL privada
funciona — ver abaixo.

Passo manual (uma vez, gratuito, caso precise repetir em outro projeto):
painel da Vercel -> projeto `antero-cartas` -> **Analytics** -> **Enable**.
Sem esse toggle, o `<Analytics />` já está no `layout.tsx` mas a plataforma
não coleta.

### Validação da máscara de URL (2026-07-29)

Navegando por `/`, `/criar` e `/c/seed-demonstracao` em produção, os três
beacons enviados foram:

    {"o":"https://cartas.anterosistemas.com.br/",           ...}
    {"o":"https://cartas.anterosistemas.com.br/criar",      ...}
    {"o":"https://cartas.anterosistemas.com.br/c/[slug]",   ...}

O slug real (`seed-demonstracao`) **não aparece em nenhum beacon** — é
substituído por `[slug]` antes do envio, exatamente como projetado em D55.

**Atenção ao testar:** o script do Web Analytics ignora navegador
automatizado (`navigator.webdriver` ou `Headless` no user agent) e não envia
beacon nenhum. Para reproduzir esta verificação é preciso mascarar as duas
coisas — do contrário parece, enganosamente, que o analytics não funciona.

**Limitação do plano gratuito:** eventos personalizados exigem plano Pro. No
Hobby só o **pageview** é coletado. Os cerca de 25 `track()` do produto
continuam funcionando (e logando em dev), mas só são encaminhados se
`NEXT_PUBLIC_ANALYTICS_CUSTOM_EVENTS_ENABLED=true` — desligado por padrão.

Para desligar o analytics por completo: `NEXT_PUBLIC_ANALYTICS_ENABLED=false`.

**Privacidade:** `beforeSend` mascara `/c/<slug>`, `/pedido/<id>` e
`/checkout/<id>` e descarta query string e fragmento — sem isso o link privado
da carta sairia do navegador, porque o Web Analytics registra a URL completa
de cada pageview.

---

## 11. SEO e compartilhamento

| Recurso | Onde | Observação |
|---|---|---|
| `sitemap.xml` | `src/app/sitemap.ts` | só `/`, `/criar`, `/demonstracao` |
| `robots.txt` | `src/app/robots.ts` | bloqueia `/c/`, `/pedido/`, `/checkout/` |
| Imagem OG | `src/app/opengraph-image.tsx` | 1200x630 PNG, gerada em build |
| Card do X | `src/app/twitter-image.tsx` | reexporta a mesma arte |
| Canonical | `src/app/layout.tsx` | relativo, acompanha `NEXT_PUBLIC_SITE_URL` |

Nada aqui precisa ser regenerado manualmente: tudo é derivado de
`NEXT_PUBLIC_SITE_URL` e de `src/config/site.ts` no build.

---

## 12. Headers de segurança

Definidos em `src/config/securityHeaders.ts` e aplicados a todas as rotas por
`next.config.ts`. Ver D57 para o raciocínio, em especial o `'unsafe-inline'`.

Conferir em produção:

    curl -sI https://cartas.anterosistemas.com.br/ | grep -i -E "content-security-policy|x-content-type|x-frame|referrer|permissions|strict-transport"

**Se um recurso parar de carregar depois de mudar a CSP**, o navegador diz
exatamente qual diretiva bloqueou (console: "violates the following Content
Security Policy directive"). Os domínios legítimos estão tabelados no
cabeçalho de `src/config/securityHeaders.ts`; qualquer adição precisa de
motivo registrado.

Atenção ao adicionar fornecedor novo: script externo, fonte externa ou pixel
de marketing exigirão nova diretiva — e nenhum deles foi previsto nesta fase.

---

## 13. Checklist manual — dispositivos físicos

Não executável por mim: depende de aparelho e rede reais. Preencher com o
resultado observado, não com o esperado.

> Fazer **depois** que o domínio definitivo estiver no ar; antes disso, os
> links e QR Codes ainda apontam para `antero-cartas.vercel.app`.

### Entrada no fluxo

| Item | Android | iPhone |
|---|---|---|
| Tempo até `/criar` mostrar interface | | |
| Skeleton aparece (sem tela branca) | | |
| Nova carta **não** traz dados da carta anterior | | |
| Retomar rascunho é uma escolha explícita | | |

### Fotos

| Item | 1 foto | 3 fotos | 6 fotos |
|---|---|---|---|
| Preview aparece imediatamente | | | |
| Tempo até o upload concluir (Wi-Fi) | | | |
| Tempo até o upload concluir (rede móvel) | | | |
| Erro exibido com clareza quando falha | | | |
| Checkout bloqueia enquanto há upload pendente | | | |

Anotar também, para pelo menos uma foto real de cada aparelho: tamanho
original, resolução original, tamanho depois da compressão e resolução final.

### Checkout e pagamento

| Item | Resultado |
|---|---|
| Painel de simulação **não** aparece em produção | |
| Mensagem de pagamento indisponível aparece | |
| Botão "Voltar" retorna ao formulário | |
| Dados da carta são preservados ao voltar | |
| Tela de sucesso sai do loading (estado terminal) | |
| Tempo aproximado até o estado terminal | |

### Carta pública e compartilhamento

| Item | Resultado |
|---|---|
| QR Code lido pela câmera abre a carta | |
| Link abre no WhatsApp | |
| Preview do WhatsApp mostra a imagem Open Graph | |
| Cadeado de HTTPS válido no navegador | |
| Música do YouTube toca na carta aberta | |
| Fotos aparecem na carta aberta | |

### Rede

| Item | Wi-Fi | Rede móvel |
|---|---|---|
| Landing abre em tempo aceitável | | |
| Upload de foto conclui | | |
| Carta pública abre | | |

---

## 14. Mercado Pago (task 013 — Fase 3)

### Checkpoints que dependem de você

1. Criar/autenticar a conta do Mercado Pago.
2. Criar uma aplicação em <https://www.mercadopago.com.br/developers/panel> (menu "Suas integrações").
3. Copiar do painel, ambiente **de teste (sandbox)** primeiro:
   - `Access Token` de teste → `MERCADOPAGO_ACCESS_TOKEN`;
   - `Public Key` de teste → `NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY`.
4. Configurar o webhook no painel (Sua aplicação → Webhooks → Configurar
   notificações):
   - URL: `https://cartas.anterosistemas.com.br/api/webhooks/mercadopago`;
   - Eventos: **Pagamentos** (`payment`);
   - Copiar a **assinatura secreta** exibida → `MERCADOPAGO_WEBHOOK_SECRET`.
5. Configurar as três variáveis na Vercel (Production, e um projeto/valores
   **diferentes** em Preview se for testar lá) e `PAYMENT_MODE=real`.

Não me peça para colar os valores no prompt — cole diretamente na Vercel
(`vercel env add`) ou no painel; eu nunca preciso ver o valor em si.

### Como funciona

- `src/server/payment/mercadopago.ts`: cria e consulta pagamentos via
  `POST/GET https://api.mercadopago.com/v1/payments`, sem SDK.
- `src/server/payment/mercadoPagoWebhookSignature.ts`: valida `x-signature`
  antes de qualquer processamento — sem `MERCADOPAGO_WEBHOOK_SECRET`
  configurada, **todo** webhook é rejeitado (fail-closed).
- `src/server/payment/mercadoPagoStatus.ts`: único lugar que traduz o
  vocabulário do Mercado Pago para o estado interno do pedido.
- `POST /api/webhooks/mercadopago`: única rota que aprova pagamento. Nunca
  confiar no retorno do navegador — ver D60/D61 em `0004_Decisions.md`.

### Validar em sandbox (antes de qualquer credencial real)

1. Com `PAYMENT_MODE=real` e as credenciais de teste, criar uma carta e ir
   até o checkout.
2. **Pix**: gerar o QR Code de teste; usar o
   [simulador de pagamentos do Mercado Pago](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/integration-test/pix)
   para aprovar/rejeitar/expirar.
3. **Cartão**: usar um [cartão de teste](https://www.mercadopago.com.br/developers/pt/docs/checkout-bricks/integration-test)
   do Mercado Pago (nunca um cartão real em sandbox).
4. Confirmar que o webhook chegou (logs da Vercel:
   `[webhook][mercadopago] processado`) e que a carta foi publicada **só**
   depois disso, não no clique do botão.
5. Repetir o mesmo pagamento de teste (reenviar a notificação pelo painel,
   se disponível) e confirmar que não duplica publicação, slug nem e-mail.
6. Registrar os IDs de teste gerados (pedido, `providerPaymentId`) para
   referência — não é preciso limpar o ambiente de teste do Mercado Pago,
   ele é isolado da produção por definição.

### Antes de trocar para credenciais de produção

Repita os passos 1–5 acima com credenciais de **produção** do Mercado Pago
(conta aprovada/homologada) mas ainda com um valor baixo/simbólico, **só
depois** de eu autorizar explicitamente. Nunca troque `MERCADOPAGO_ACCESS_TOKEN`
de teste para produção sem essa autorização — ver seção 16.

### Suporte e estorno

- **Ver o estado de um pagamento**: painel do Mercado Pago (busca por
  `external_reference` = id do pedido) ou `provider.getPaymentStatus(providerPaymentId)`.
- **Estornar**: pelo painel do Mercado Pago (Atividade → o pagamento →
  Devolver). O webhook de `refunded` chega automaticamente e move o pedido
  para `REFUNDED` — nenhuma ação manual no banco é necessária. O link da
  cartinha só sai do ar quando **não resta nenhum pedido `PAID`** nela:
  estornar uma cobrança duplicada mantém a cartinha no ar (task 014, seção 1).
- **Contestação (chargeback)**: o Mercado Pago notifica via webhook
  (`charged_back`); o pedido some da vitrine de "válidos" mas o registro
  fica no banco para consulta/suporte.
- **Pedido "preso" em `PENDING`**: ver a subseção **TODO pós-MVP —
  reconciliação automática de pagamentos ambíguos**, logo abaixo, para o
  cenário completo e o procedimento manual provisório.

### TODO pós-MVP — reconciliação automática de pagamentos ambíguos

**Cenário.** O Mercado Pago cria a cobrança, mas a resposta HTTP se perde
antes de `recordPaymentAttempt` gravar qualquer coisa — timeout de função
serverless, queda de conexão, 5xx (ver seção 6.1, "falha ambígua") — **e** o
webhook correspondente também não chega (ou ainda não chegou). É o único
elo que falta para fechar o ciclo: se o webhook chega depois, mesmo tarde,
`resolveWebhookOutcome` (`src/server/orderService.ts`) já vincula
`providerPaymentId` atomicamente e resolve tudo sozinho (task 013 seção 9,
correção de 2026-08-29). O que falta é o caso em que o webhook **nunca**
chega — falha de entrega do provedor, notificação perdida, URL
temporariamente fora do ar.

**Comportamento atual (fail-closed).** A reserva ambígua (`cardClaimedAt`/
`cardIdempotencyKey`/`cardTokenFingerprint`, ou o equivalente do Pix) fica
gravada indefinidamente — nada a libera sozinha. O pedido permanece
`PENDING` e `isCardBusy`/`isPixBusy` continuam bloqueando qualquer outra
tentativa de cobrança para aquele pedido (mesmo pagamento, Pix ou cartão),
exatamente para impedir uma segunda cobrança enquanto o desfecho da primeira
continuar desconhecido.

**Risco atual.** Se o Mercado Pago aprovou a cobrança de verdade e só a
notificação se perdeu, o cliente pagou e a carta não é publicada até que
alguém do suporte intervenha manualmente. Volume baixo do MVP torna esse
risco aceitável por ora — mas ele não desaparece sozinho com o tempo.

**Decisão do MVP.** Aceitar tratamento manual (ver procedimento abaixo)
devido ao baixo volume inicial de vendas. Nenhum mecanismo automático foi
implementado nesta tarefa — só documentado.

**Implementação futura (não implementada):**

- pesquisa em `GET /v1/payments/search?external_reference=<order.id>` no
  Mercado Pago, para descobrir uma cobrança sem depender do webhook;
- reutilização das validações já existentes de valor, moeda e método
  (`validateWebhookSnapshot`/`toCentsExact`/`mapMercadoPagoPaymentMethod`,
  `src/server/orderService.ts` e `src/server/payment/`) — a busca não deve
  reabrir a discussão sobre o que já foi decidido para o webhook, só
  alimentá-la com o pagamento encontrado;
- seleção **conservadora**: zero candidatos não faz nada; um candidato segue
  para as mesmas validações do webhook; mais de um candidato para o mesmo
  `external_reference` não deve escolher sozinho — exige decisão humana;
- idempotência: reconciliar o mesmo pedido duas vezes não pode duplicar
  publicação nem e-mail (reusar `applyMercadoPagoWebhook`/
  `finalizeOrderAsPaid`, que já são idempotentes, em vez de um caminho
  paralelo);
- rota protegida por `CRON_SECRET` (ou mecanismo equivalente) — nunca
  pública;
- Vercel Cron (ou mecanismo equivalente) chamando essa rota periodicamente;
- uma ferramenta administrativa/manual para reconciliar **uma** Order
  específica sob demanda, para os casos que o cron ainda não cobrir ou que
  precisem de decisão humana (múltiplos candidatos, valor divergente etc.).

**Gatilhos para priorizar esta implementação:**

- o primeiro caso real de pedido preso com pagamento aprovado;
- aumento relevante no volume de vendas (o tratamento manual deixa de
  escalar);
- o atendimento manual do procedimento abaixo virando recorrente.

**Procedimento manual provisório (sem SQL de escrita, só leitura):**

1. Localize a Order pelo suporte — e-mail do comprador ou id do pedido
   (link `/pedido/<id>/sucesso` ou o que o comprador informar).
2. Pesquise a `external_reference` (= id da Order) no painel do Mercado
   Pago (Atividade → busca) ou via `GET /v1/payments/search`.
3. Confira, no pagamento encontrado: `id`, `transaction_amount`,
   `currency_id`, `payment_method_id`/`payment_type_id` e `status` — contra
   os mesmos dados da Order (`amount`, `currency`, método esperado).
4. **Nunca** limpe reservas (`cardClaimedAt`/`cardIdempotencyKey`/
   `pixClaimedAt`/`pixIdempotencyKey`) nem marque a Order como `PAID`
   manualmente sem essa comprovação — escrever esses campos direto no banco
   contorna todas as validações que existem por escrito no código.
5. Se o pagamento estiver **aprovado** e a aplicação não tiver entregue a
   carta: registre o incidente (id do pedido, id do pagamento, datas) e
   resolva a entrega/reembolso de forma controlada e rastreável — não pelo
   banco direto.
6. Se **não houver** pagamento correspondente (ou ele não bater com a
   Order): não libere a tentativa às cegas — a reserva existe justamente
   para essa incerteza continuar bloqueando uma segunda cobrança.

---

## 15. Resend — e-mail transacional (task 013 — Fase 3)

### Checkpoints que dependem de você

1. Criar/autenticar a conta em <https://resend.com>.
2. Adicionar e verificar o domínio de envio (Resend → Domains → Add Domain).
   Sugestão de remetente: `cartas@anterosistemas.com.br` (ou um subdomínio
   dedicado, ex. `send.anterosistemas.com.br`, se preferir isolar reputação).
3. O Resend fornece os registros DNS exatos (tipo, nome, valor, TTL) — não
   altero o DNS automaticamente; aguardo você configurar na Cloudflare e
   confirmar.
4. Depois de propagado, clicar "Verify" no painel do Resend e confirmar:
   SPF, DKIM e (se configurado) DMARC como **verificados**.
5. Copiar a API key → `RESEND_API_KEY`, e configurar `EMAIL_FROM` com o
   remetente completo, ex.: `Antero Cartas <cartas@anterosistemas.com.br>`.
6. Configurar as duas variáveis na Vercel (Production) e `EMAIL_MODE=real`.

### Como funciona

- `src/server/email/resend.ts`: `POST https://api.resend.com/emails`, sem
  SDK — mesmo critério do Mercado Pago e do Supabase Storage.
- `src/server/email/render.ts`: template único, usado também pelo mock —
  nunca diverge entre o que se vê em dev (`/api/dev/emails`) e o que é
  enviado de verdade.
- Reprocessamento de falha: `pnpm exec tsx scripts/reprocessFailedEmails.ts`
  (dry run por padrão; `--confirm` para reenviar de fato). Ver seção 12 da
  task 013 e D65.

### Validar

1. Com `EMAIL_MODE=real` e domínio verificado, publicar uma carta de teste
   (via sandbox do Mercado Pago) e confirmar o e-mail chegando na caixa de
   entrada (não em spam) com: nome do comprador, link, QR Code, plano,
   prazo, canal de suporte e aviso para guardar o link.
2. Confirmar que **não** contém: token de edição, CPF, dados de pagamento,
   texto integral da carta.
3. Forçar uma falha (ex.: e-mail de destino inválido) e confirmar que
   `EmailDelivery.status` vira `FAILED` sem desfazer a publicação da carta.
4. Rodar `scripts/reprocessFailedEmails.ts --confirm` e confirmar o reenvio.

---

## 16. Checklist de ativação de produção (task 013, seção 19)

Antes de trocar qualquer credencial de teste para produção:

- [ ] Conta do Mercado Pago aprovada/homologada
- [ ] Credenciais de produção do Mercado Pago obtidas (ainda não coladas)
- [ ] Webhook configurado com a URL pública e testado em produção real
- [ ] Assinatura do webhook validada (evento real chega e é aceito)
- [ ] Domínio de e-mail verificado no Resend (SPF/DKIM/DMARC)
- [ ] E-mail de teste entregue com sucesso (não em spam)
- [ ] Smoke test sandbox completo aprovado (seção 14, "Validar em sandbox")
- [ ] `RUN_DB_TESTS=true pnpm test` passando
- [ ] Mocks continuam bloqueados (`ALLOW_MOCK_PAYMENT_CONFIRMATION` ausente
      em Production, `DEV_EMAILS_ENABLED=false`)
- [ ] Sentry ativo e validado
- [ ] Analytics ativo
- [ ] Canal de suporte definido (WhatsApp real, não `5599999999999`)
- [ ] Termos e privacidade revisados para venda real
- [ ] Valor dos planos confirmado com a Antero

Só depois de marcar tudo acima, e **com autorização explícita**, executar em
ordem:

1. Trocar `MERCADOPAGO_ACCESS_TOKEN`/`NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY`/
   `MERCADOPAGO_WEBHOOK_SECRET` de teste para produção.
2. Trocar `RESEND_API_KEY`/`EMAIL_FROM` para o remetente definitivo (se
   ainda não era o mesmo do teste).
3. Confirmar `PAYMENT_MODE=real` e `EMAIL_MODE=real` em Production.
4. Novo deploy.
5. Uma compra real de valor baixo, feita por você, ponta a ponta.
6. Só então anunciar o produto como disponível para venda.

Nunca pule a etapa 5 — é a única forma de confirmar que dinheiro de verdade
resulta em carta publicada e e-mail entregue.

## 17. Rollback (Fase 3)

- **Voltar para mocks rapidamente**: `PAYMENT_MODE=mock` e `EMAIL_MODE=mock`
  em Production + novo deploy. Pedidos já `PAID`/publicados não são afetados
  — só pedidos novos passam a usar o mock de novo.
- **Webhook com problema**: como toda a lógica é idempotente (D60), é seguro
  desligar e religar `MERCADOPAGO_WEBHOOK_SECRET` ou mesmo recriar o webhook
  no painel — nenhuma notificação reprocessada duplica efeito.
- **Migration**: a migration desta fase (`CHARGED_BACK` + `PaymentEvent`) é
  puramente aditiva; não há rollback de schema necessário mesmo revertendo
  o código para antes da Fase 3.
