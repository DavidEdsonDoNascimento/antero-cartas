# 0012 — Painel administrativo: acesso · Antero Cartas

O painel fica em `/admin` e o login em `/admin/login`, com **e-mail e senha**. Há **uma
única conta**: sem cadastro, sem vários administradores, sem permissões e sem recuperação
de senha por e-mail. A criação de cartinhas continua sem login.

Decisões: D77 (base da autenticação) e D78 (troca de senha + TOTP por e-mail + senha),
em `docs/0004_Decisions.md`.

## 1. Como funciona

| Item | Como é feito |
|---|---|
| Conta | e-mail em `ADMIN_LOGIN_EMAIL` (comparado sem diferenciar maiúsculas) e hash scrypt da senha (`node:crypto`, N=2^15, r=8, p=3) em `ADMIN_PASSWORD_HASH`. A senha em si não fica em lugar nenhum |
| Resposta | e-mail errado e senha errada recebem a mesma mensagem ("E-mail ou senha inválidos.") e custam o mesmo tempo: a senha é sempre verificada, mesmo com o e-mail errado |
| Sessão | token aleatório de 256 bits em cookie `HttpOnly`, `SameSite=Strict` e `Secure` em produção (`__Host-antero_admin`). O banco guarda só o SHA-256 dele (`AdminSession`) |
| Expiração | 12 h no máximo; 2 h sem uso também encerram |
| Tentativas | ver §1.1 |
| Autorização | `requireAdminPage()` em toda página e `requireAdminApi(req)` em toda rota (`src/server/admin/guard.ts`). O layout não autoriza nada. `adminWiring.test.ts` falha se uma página ou rota esquecer a guarda |
| CSRF | as mutações exigem `Origin` do próprio site (e `Sec-Fetch-Site: same-origin` quando o navegador o envia). O login só aceita JSON |
| Auditoria | `AdminAuditLog`: `login_success`, `login_failed` (motivo `invalid_email`, `invalid_password` ou `invalid_email_and_password`), `login_blocked`, `logout`, `sessions_revoked`. Nunca grava senha, e-mail digitado, token, IP em claro ou conteúdo de cartinha. O cliente vira um HMAC do IP |
| Privacidade | `/admin` e `/api/admin` saem com `X-Robots-Tag: noindex`, ficam bloqueados no `robots.txt` e fora do sitemap. O analytics descarta pageviews de `/admin` e as respostas são `no-store` |
| Sem configuração | se uma das variáveis faltar ou for inválida, o painel fica desligado: o login responde "Acesso indisponível" e nenhuma sessão vale. O resto do site não é afetado |

### 1.1 Proteção contra tentativas

| Camada | Regra |
|---|---|
| Rajada | 10 tentativas por minuto por cliente, em memória, antes de qualquer acesso ao banco |
| Por cliente | 5 falhas em 15 min bloqueiam **aquele cliente** (IP; IPv6 por /64) por 15 min. Contagem no banco: vale entre reinícios. Um cliente só bloqueia a si mesmo |
| Ataque distribuído | com **30 ou mais falhas no total** em 15 min, o servidor registra `[admin] ALERTA` no log (no máximo um a cada 15 min). **Não bloqueia ninguém**: o primeiro acesso e um computador novo continuam entrando com e-mail e senha corretos |
| Sobrecarga | no máximo 2 verificações de senha ao mesmo tempo (scrypt usa 32 MiB e o pool de threads do Node). Acima disso a tentativa é recusada sem calcular nada; o site público não fica lento |

Tentativas recusadas por bloqueio não contam como falha: insistir não prolonga o bloqueio.
Não existe bloqueio global: falhas vindas de muitos endereços trancariam o painel para o
administrador, e um atacante conseguiria isso facilmente. O risco que sobra está em §9.

Arquivos: `src/server/admin/*`, `src/app/admin/*`, `src/app/api/admin/*`,
`src/components/admin/*`, `scripts/adminCredentials.ts` e as migrations
`prisma/migrations/20261216120000_admin_auth_foundation` e
`prisma/migrations/20261217120000_admin_email_password_auth`.

## 2. Variáveis de ambiente

| Variável | Onde | Conteúdo |
|---|---|---|
| `ADMIN_LOGIN_EMAIL` | runtime do servidor | e-mail da conta (só identifica; não recebe mensagens) |
| `ADMIN_PASSWORD_HASH` | runtime do servidor | `scrypt:<log2N>:<r>:<p>:<sal>:<hash>` (sem `$`, seguro para `.env`) |

As duas são **variáveis de runtime**. Nunca use o prefixo `NEXT_PUBLIC_`, nunca as passe como
argumento de build (o `Dockerfile` não as recebe) e nunca as versione. O hash não se reverte,
mas trate-o como segredo: com ele, um atacante pode testar senhas offline, sem limite de
tentativas. O e-mail não é segredo forte, mas também não deve aparecer em lugar público.

`ADMIN_TOTP_SECRET` (etapa 1) **não é mais lida**. Se continuar no ambiente, o servidor só
avisa uma vez no log, sem o valor. Remova-a.

## 3. Gerar as credenciais (localmente)

```bash
pnpm admin:credentials
```

1. Digite o e-mail da conta.
2. Digite a senha duas vezes; ela não aparece na tela. São pelo menos 16 caracteres: use uma
   frase-senha ou o gerador do seu gerenciador de senhas.
3. Copie as duas linhas `ADMIN_…=` que o comando imprime para o ambiente do servidor.

A senha nunca é impressa nem gravada; só sai o hash. Nada é escrito em arquivo, enviado pela
rede ou registrado em log. Não cole as linhas em chat, issue, PR ou commit. Opções:
`--password-only` troca só a senha, `--email <e-mail>` evita a pergunta, e `--password-stdin`
lê a senha da entrada padrão quando não há terminal.

Guarde o e-mail e a senha no gerenciador de senhas.

## 4. Desenvolvimento local

```bash
pnpm admin:credentials          # gere credenciais SÓ para o ambiente local
# cole as duas linhas em .env.local (ignorado pelo git)
pnpm db:migrate                 # aplica as migrations no banco local
pnpm dev
# http://localhost:3000/admin  → redireciona para /admin/login
```

Acesse por `http://localhost:<porta>`, não por `127.0.0.1`: a proteção de origem compara
o `Origin` do navegador com o endereço do site, e os dois nomes contam como origens
diferentes (o login responderia "Origem da requisição não permitida").

Em `next dev`/`APP_ENV=local` o cookie se chama `antero_admin` e não é `Secure`. O Chrome
aceita cookie `Secure` em `http://localhost`, mas isso não é garantido em todo navegador nem
ao acessar por um IP da rede em `http`. Em produção (`APP_ENV=production`) o cookie é sempre
`Secure` com o prefixo `__Host-`. No ambiente
local em contêiner (`compose.local.yaml`) as duas variáveis passam de `.env` ou do shell
para o app:

```bash
ADMIN_LOGIN_EMAIL='…' ADMIN_PASSWORD_HASH='…' docker compose -f compose.local.yaml up -d --build
# http://localhost:3100/admin
```

Use credenciais diferentes das de produção em todo ambiente que não seja produção.

## 5. Uso

- **Entrar:** `/admin/login`, e-mail e senha.
- **Sair:** o botão "Sair" em `/admin` revoga a sessão no banco e apaga o cookie.
- **Encerrar todas as sessões:** botão "Encerrar todas as sessões" em `/admin`. Use se
  entrou num computador de terceiros. Encerra inclusive a atual.
- **Bloqueado ("Muitas tentativas")**: espere 15 minutos. Tentar de novo durante o bloqueio
  não o prolonga. O bloqueio vale só para o endereço que errou.
- **Alerta no log** `[admin] ALERTA: … tentativas de login inválidas em 15 min`: alguém está
  testando senhas, provavelmente de muitos endereços. Nada é bloqueado e você continua
  entrando normalmente. Confira se a senha é longa e única; se houver qualquer dúvida,
  troque-a (§7). Se o alerta se repetir, considere o filtro no Traefik (§9).
- **Link de fora** (e-mail, chat) para `/admin` abre o login mesmo com sessão ativa: o cookie
  `SameSite=Strict` não vai em navegação vinda de outro site. Recarregar a página resolve.

## 6. Revogar sessões sem acessar o painel

Qualquer uma destas formas funciona sozinha:

1. **Trocar o e-mail ou a senha** no ambiente do servidor e reiniciar a aplicação. Cada sessão
   guarda uma impressão das credenciais vigentes, então todas deixam de valer na hora, sem
   script.
2. **SQL**, no banco do ambiente, por quem já tem acesso a ele:

   ```sql
   UPDATE "AdminSession" SET "revokedAt" = now(), "revokedReason" = 'manual'
   WHERE "revokedAt" IS NULL;
   ```

Sessões não são apagadas, só revogadas: o histórico fica para auditoria.

## 7. Recuperar o acesso (esqueci a senha / a senha pode ter vazado)

Não há recuperação por e-mail, de propósito. Quem administra o servidor recupera o acesso:

1. Num computador confiável: `pnpm admin:credentials --password-only` (ou sem a opção, para
   trocar também o e-mail).
2. No Coolify, substitua `ADMIN_PASSWORD_HASH` (e `ADMIN_LOGIN_EMAIL`, se mudou) e reinicie a
   aplicação. A senha antiga deixa de valer e todas as sessões abertas se encerram.
3. Entre com a senha nova.

## 8. Produção (Coolify)

### 8.1 Migração do login com TOTP para e-mail + senha (uma vez)

1. **Migration** `20261217120000_admin_email_password_auth`: só torna opcional a coluna
   `AdminSession.totpStep` (`DROP NOT NULL`). Não apaga nem reescreve dados, é instantânea e
   não toca em cartinhas, pedidos ou pagamentos. Entra pelo caminho normal do contêiner
   (`MIGRATE_ON_START`, D68) no deploy autorizado. Não rode à mão.
2. **Antes do deploy**, no Coolify (aplicação → *Environment Variables*):
   - crie `ADMIN_LOGIN_EMAIL` com o e-mail escolhido;
   - mantenha `ADMIN_PASSWORD_HASH` (a mesma senha continua valendo) ou troque-a por uma nova
     (`pnpm admin:credentials`);
   - desmarque *Build Variable* nas duas: são só de runtime.

   A imagem atual ignora `ADMIN_LOGIN_EMAIL`, então criá-la antes não muda nada até o deploy.
3. **Deploy** (merge na `master`). Ao subir a imagem nova:
   - toda sessão aberta com TOTP deixa de valer (a impressão das credenciais mudou de
     versão); é preciso entrar de novo, com e-mail e senha;
   - se `ADMIN_LOGIN_EMAIL` faltar, o painel fica "Acesso indisponível" e o site segue normal.
     Crie a variável e reinicie.
4. **Depois de confirmar o login novo**, apague `ADMIN_TOTP_SECRET` do Coolify e remova a
   conta "Antero Cartas" do aplicativo autenticador. Até lá, a variável é ignorada.
5. **Rollback:** a imagem anterior funciona com o banco migrado (testado: o client dela lê
   as linhas novas com `totpStep` vazio e cria sessões normalmente), desde que
   `ADMIN_TOTP_SECRET` exista. Por isso, só apague a variável depois do passo 4. Enquanto
   houver sessões sem passo TOTP, a imagem anterior só impede reutilizar o **mesmo** código,
   não um código anterior ainda dentro da janela de 30 s: aceitável num rollback curto.

### 8.2 Verificar

Abra `https://<domínio>/admin` (deve ir para o login), entre, confira nas ferramentas do
navegador o cookie `__Host-antero_admin` (HttpOnly, Secure, SameSite=Strict) e clique em
"Sair".

### 8.3 IP do cliente

O limite por cliente usa só o último endereço de `X-Forwarded-For`, o que o Traefik
acrescenta: o endereço que abriu a conexão com ele. O que o cliente escreve antes disso é
ignorado, e `X-Real-IP` não é lido. IPv6 conta por /64. Duas premissas:

- o DNS na Cloudflare está em **"DNS only"** (conferido em 2026-12-16: a resposta vem direto
  do servidor, sem `cf-ray`). Se a nuvem laranja for ligada, todos os acessos passam a chegar
  com IPs da Cloudflare e o limite por cliente perde a precisão: bloqueia mais cedo, nunca
  permite mais tentativas, mas aí um terceiro poderia bloquear o seu acesso por 15 min;
- a aplicação **não tem porta publicada** no host e só é alcançada pelo Traefik. **Ainda não
  conferido:** verifique no Coolify que *Ports Mappings* está vazio. Com porta direta, o
  `X-Forwarded-For` seria escrito pelo cliente.

## 9. Riscos e limitações conhecidas

- **Sem segundo fator** (D78). A segurança da conta depende de uma senha longa, única e
  guardada só no gerenciador. Quem obtiver a senha (vazamento, phishing, gerenciador
  comprometido, computador com keylogger) entra sem mais nenhuma barreira. O alerta de
  ataque não detecta um login feito com a senha correta.
- O e-mail é um identificador conhecido, não um segredo: na prática, quem ataca precisa
  adivinhar só a senha. Com 16+ caracteres aleatórios e os limites acima, adivinhar online é
  inviável; o risco real é a senha sair de outro lugar.
- Conta única. Se as credenciais vazarem, a resposta é trocá-las (§7); não há como
  desabilitar uma pessoa específica.
- **Ataque distribuído (risco residual).** Cada endereço tem 5 tentativas a cada 15 min, mas
  não há limite global. Com muitos endereços, o atacante faz mais palpites. Exemplo: 1.000
  IPs dão ~20 mil por hora; mais que isso esbarra no teto de 2 verificações simultâneas
  (~12 por segundo). Contra uma senha aleatória de 16+ caracteres isso não chega perto; contra
  uma senha fraca ou reutilizada, chega. O alerta avisa, mas não impede. Se o alerta aparecer
  com frequência, o próximo passo é filtrar na borda, sem mudar a aplicação: um middleware
  do Traefik no Coolify para `/admin` e `/api/admin` — `ipAllowList` (só os IPs do
  administrador, se forem estáveis), `rateLimit` por IP ou `basicAuth` como porta extra.
  CAPTCHA, Redis ou serviço externo não foram adotados.
- Como no máximo 2 senhas são verificadas ao mesmo tempo, um ataque com muitos endereços pode
  ocupar as duas vagas e fazer o seu login responder "Muitas tentativas" de vez em quando
  enquanto durar (tentar de novo costuma passar). O site público não é afetado, e sessões já
  abertas continuam funcionando.
- Tentativas recusadas por bloqueio também são registradas: um ataque contínuo faz
  `AdminAuditLog` crescer.
- Quem compartilha o IP com você (mesma rede ou CGNAT de operadora) e erra 5 vezes bloqueia
  esse IP por 15 min.
- Sem tela de auditoria. Os registros ficam em `AdminAuditLog` e são consultados por SQL até
  uma etapa futura.
- Os registros de auditoria não expiram sozinhos. O volume esperado é pequeno.

## 10. Dashboard (visão geral)

`/admin` mostra os indicadores do negócio. É uma página de servidor: chama `requireAdminPage()`
antes de ler a URL ou consultar o banco, não tem API própria e não usa JavaScript no cliente
(filtros por link e formulário GET). Consultas em `src/server/admin/dashboard/metrics.ts`,
períodos em `src/server/admin/dashboard/period.ts`.

### 10.1 Períodos

Hoje, últimos 7 dias (hoje + 6), últimos 30 dias (padrão) e personalizado (até 366 dias). Os
dias são os do calendário de `America/Sao_Paulo`; cada período vira o intervalo UTC
`[meia-noite do primeiro dia, meia-noite depois do último)`. O banco guarda UTC.

### 10.2 Integridade dos indicadores

| Indicador | Regra | Data de referência |
|---|---|---|
| Cartinhas criadas | `Cart` criadas. Cada visita a `/criar` cria um rascunho; o subtotal "já têm mensagem" filtra os vazios | `Cart.createdAt` |
| Cartinhas publicadas | `Cart.status = PUBLISHED` | `Cart.publishedAt` (= aprovação) |
| Vendas | cartinhas distintas com pagamento real aprovado, contadas no dia da **primeira** aprovação | `min(Order.paidAt)` por cartinha |
| Receita bruta aprovada | soma de `Order.amount` dos pagamentos reais aprovados (inclui os depois revertidos) | `Order.paidAt` |
| Reembolsos e chargebacks | aprovados no período que hoje estão `REFUNDED`/`CHARGED_BACK` | `Order.paidAt` (coorte) |
| Receita após reembolsos conhecidos | bruta − reembolsos − chargebacks, antes das taxas | `Order.paidAt` |
| Pedidos pendentes | pedidos reais `PENDING` | `Order.createdAt` |

- **Real** = `Order.provider <> 'mock'`. Pedidos mock nunca entram em receita, vendas,
  pendentes ou reembolsos; aparecem só como contagem à parte.
- **Aprovado** = `paidAt` preenchido e status `PAID | REFUNDED | CHARGED_BACK`. `paidAt` só é
  gravado em `PENDING → PAID` e nunca é apagado.
- **Valor**: `Order.amount` é definido pelo servidor e o webhook só aprova quando o valor do
  Mercado Pago bate exatamente com ele.
- **Cobrança duplicada** (duas aprovações reais na mesma cartinha): soma duas vezes na receita,
  conta uma venda e é sinalizada.
- **Revertido sem aprovação** (`PENDING → REFUNDED/CHARGED_BACK`, `paidAt` nulo): fica fora dos
  totais e é sinalizado.

### 10.3 Como ler os indicadores financeiros

- **Receita bruta aprovada** é tudo o que foi cobrado e aprovado no período, pelo valor do pedido,
  antes das taxas do Mercado Pago. Inclui pagamentos que depois foram reembolsados ou contestados.
- **Reembolsos e chargebacks** são os pagamentos aprovados no período que hoje estão revertidos,
  com quantidade e valor de cada tipo.
- **Receita após reembolsos conhecidos** = bruta − reembolsos − chargebacks. Não é lucro, saldo
  na conta nem valor disponível para saque.
- **Vendas × pagamentos aprovados.** "Vendas" conta cartinhas: cada cartinha vendida conta uma
  vez, no dia da primeira aprovação real. "Pagamentos aprovados" (no card da receita) conta
  transações: uma cartinha pode ter mais de uma. Por isso os dois números podem diferir.
- **Cobrança duplicada.** Se uma cartinha tem duas ou mais cobranças reais aprovadas (ex.: Pix
  antigo pago depois de trocar de plano), cada cobrança soma na receita — o dinheiro entrou —,
  mas a cartinha conta uma única venda, e o card "Vendas" mostra quantas estão nessa situação
  para conferência e eventual reembolso no Mercado Pago. Uma segunda cobrança de uma cartinha
  vendida num período anterior entra na receita do período, não em "Vendas".
- **Mock.** Pagamentos de teste (`provider = "mock"`) nunca entram em receita, vendas, pendentes
  ou reembolsos. O quadro "Como ler estes números" informa quantos ficaram de fora, a atividade
  recente os marca como "teste" e "Cartinhas publicadas" indica as publicadas só com pagamento
  de teste.
- **Reembolsos agrupados pela data da aprovação.** O banco não guarda quando o reembolso
  aconteceu (só o estado atual do pedido). Por isso um reembolso aparece no período em que o
  pagamento foi **aprovado**, não no período em que o dinheiro foi devolvido. Vantagem: a
  receita após reembolsos de um período nunca mistura pagamentos de outros períodos.
  Consequência: os números de um período passado podem diminuir quando um pagamento dele for
  reembolsado depois.
- **Períodos em São Paulo.** "Hoje" é o dia do calendário de Brasília; um pagamento às 23:30 do
  dia 16 conta no dia 16, mesmo já sendo dia 17 em UTC (ver 10.1).

### 10.4 Limitações

- Estorno **parcial** não é representado: o Mercado Pago mantém o pagamento `approved`, o pedido
  continua `PAID` e o valor estornado não aparece em lugar nenhum. A receita após reembolsos é,
  portanto, um teto; confira no painel do Mercado Pago antes de usar os valores em contas. A
  própria tela repete esse aviso.
- Não há data do reembolso no banco; por isso os reembolsos seguem a data da aprovação.
- Disputa em andamento (`in_mediation`) não muda o pedido já `PAID`.
- Não é lucro, saldo nem valor disponível para saque (sem taxas, prazos de liberação ou retenções).
- `Order.paidAt`, `Order.createdAt` e `Cart.publishedAt` não têm índice. Com o volume atual não
  importa; acima de dezenas de milhares de pedidos, vale uma migration aditiva com esses índices.

## 11. Planos e preços

`/admin/planos` altera o preço de cada plano sem deploy, com confirmação, histórico e
auditoria. Arquitetura, regras de pedidos e pagamentos, rollback e checklist de implantação:
`docs/0013_Planos_e_Precos.md` (D79).
