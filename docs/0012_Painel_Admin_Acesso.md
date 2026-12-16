# 0012 — Painel administrativo: acesso · Antero Cartas

Etapa 1 do painel: só a autenticação. O painel fica em `/admin` e o login em
`/admin/login`. Há **uma única conta**: sem cadastro, sem vários administradores,
sem permissões e sem recuperação de senha por e-mail. A criação de cartinhas
continua sem login.

Decisão: D77 (`docs/0004_Decisions.md`).

## 1. Como funciona

| Item | Como é feito |
|---|---|
| Senha | hash scrypt (`node:crypto`, N=2^15, r=8, p=3) em `ADMIN_PASSWORD_HASH` |
| Segundo fator | TOTP de aplicativo autenticador (RFC 6238, biblioteca `otpauth`), segredo em `ADMIN_TOTP_SECRET` |
| Sessão | token aleatório de 256 bits em cookie `HttpOnly`, `SameSite=Strict` e `Secure` em produção (`__Host-antero_admin`). O banco guarda só o SHA-256 dele (`AdminSession`) |
| Expiração | 12 h no máximo; 2 h sem uso também encerram |
| Tentativas | 5 falhas do mesmo cliente em 15 min bloqueiam aquele cliente. 5 falhas **com a senha correta** (código errado ou reutilizado), de qualquer origem, bloqueiam todo login por 15 min e geram um alerta no log, porque só quem conhece a senha consegue isso. Senha errada nunca bloqueia o painel para todos. As contagens ficam no banco. Antes delas, rajadas do mesmo cliente são cortadas em memória, e no máximo 2 verificações de senha rodam ao mesmo tempo |
| Reutilização do código | cada código TOTP abre no máximo uma sessão; um código anterior ao último usado é recusado |
| Autorização | `requireAdminPage()` em toda página e `requireAdminApi(req)` em toda rota (`src/server/admin/guard.ts`). O layout não autoriza nada. `adminWiring.test.ts` falha se uma página ou rota esquecer a guarda |
| CSRF | as mutações exigem `Origin` do próprio site (e `Sec-Fetch-Site: same-origin` quando o navegador o envia). O login só aceita JSON |
| Auditoria | `AdminAuditLog`: `login_success`, `login_failed` (com o motivo), `login_blocked`, `logout`, `sessions_revoked`. Nunca grava senha, código, token, IP em claro ou conteúdo de cartinha. O cliente vira um HMAC do IP |
| Privacidade | `/admin` e `/api/admin` saem com `X-Robots-Tag: noindex`, ficam bloqueados no `robots.txt` e fora do sitemap. O analytics descarta pageviews de `/admin` e as respostas são `no-store` |
| Sem configuração | se uma das variáveis faltar ou for inválida, o painel fica desligado: o login responde "Acesso indisponível" e nenhuma sessão vale. O resto do site não é afetado |

Arquivos: `src/server/admin/*`, `src/app/admin/*`, `src/app/api/admin/*`,
`src/components/admin/*`, `scripts/adminCredentials.ts` e a migration
`prisma/migrations/20261216120000_admin_auth_foundation`.

## 2. Variáveis de ambiente

| Variável | Onde | Conteúdo |
|---|---|---|
| `ADMIN_PASSWORD_HASH` | runtime do servidor | `scrypt:<log2N>:<r>:<p>:<sal>:<hash>` (sem `$`, seguro para `.env`) |
| `ADMIN_TOTP_SECRET` | runtime do servidor | segredo base32 de 32 caracteres (160 bits) |

As duas são **segredos de runtime**. Nunca use o prefixo `NEXT_PUBLIC_`, nunca as passe
como argumento de build (o `Dockerfile` não as recebe) e nunca as versione. Nenhuma das
duas é a senha em si: o hash não se reverte, mas o segredo TOTP gera códigos válidos e deve
ser tratado como senha.

## 3. Gerar as credenciais (localmente)

```bash
pnpm admin:credentials
```

1. Digite a senha duas vezes; ela não aparece na tela. São pelo menos 16 caracteres: use uma
   frase-senha ou o gerador do seu gerenciador de senhas.
2. Escaneie o QR Code no aplicativo autenticador (Google Authenticator, Microsoft
   Authenticator, 1Password, Aegis, Bitwarden…). Sem câmera, cadastre a chave mostrada
   abaixo do QR, tipo "baseado em tempo".
3. Digite o código que o aplicativo mostra, para confirmar o cadastro.
4. Copie as duas linhas `ADMIN_…=` que o comando imprime para o ambiente do servidor.

Nada é gravado em arquivo, enviado pela rede ou registrado em log. Não cole as linhas em chat,
issue, PR ou commit. Opções: `--password-only` troca só a senha, `--totp-only` troca só o
autenticador, e `--password-stdin` lê a senha da entrada padrão quando não há terminal.

Guarde a senha no gerenciador. Se o aplicativo oferecer, guarde também um backup do
autenticador (ou a chave em texto, no gerenciador), separado da senha.

## 4. Desenvolvimento local

```bash
pnpm admin:credentials          # gere credenciais SÓ para o ambiente local
# cole as duas linhas em .env.local (ignorado pelo git)
pnpm db:migrate                 # aplica a migration no banco local
pnpm dev
# http://localhost:3000/admin  → redireciona para /admin/login
```

Acesse por `http://localhost:<porta>`, não por `127.0.0.1`: a proteção de origem compara
o `Origin` do navegador com o endereço do site, e os dois nomes contam como origens
diferentes (o login responderia "Origem da requisição não permitida").

Em `next dev`/`APP_ENV=local` o cookie se chama `antero_admin` e não é `Secure`. O Chrome
aceita cookie `Secure` em `http://localhost`, mas isso não é garantido em todo navegador nem
ao acessar por um IP da rede em `http`. Em produção (`APP_ENV=production`) o cookie é sempre
`Secure` com o prefixo `__Host-`. No ambiente local em
contêiner (`compose.local.yaml`) as duas variáveis passam de `.env` ou do shell para o app:

```bash
ADMIN_PASSWORD_HASH='…' ADMIN_TOTP_SECRET='…' docker compose -f compose.local.yaml up -d --build
# http://localhost:3100/admin
```

Use credenciais diferentes das de produção em todo ambiente que não seja produção.

## 5. Uso

- **Entrar:** `/admin/login`, senha e código do aplicativo. Cada código vale uma vez; se o
  login falhar, espere o próximo código.
- **Sair:** o botão "Sair" em `/admin` revoga a sessão no banco e apaga o cookie.
- **Encerrar todas as sessões:** botão "Encerrar todas as sessões" em `/admin`. Use se
  entrou num computador de terceiros. Encerra inclusive a atual.
- **Bloqueado ("Muitas tentativas")**: espere 15 minutos. Tentar de novo durante o bloqueio
  não o prolonga.
- **Alerta no log** `[admin] ALERTA: … senha administrativa CORRETA e código inválido`: se não
  foi você errando o código, a senha vazou. Troque as credenciais (§7). O bloqueio ainda
  dura até 15 min depois da troca.
- **Link de fora** (e-mail, chat) para `/admin` abre o login mesmo com sessão ativa: o cookie
  `SameSite=Strict` não vai em navegação vinda de outro site. Recarregar a página resolve.

## 6. Revogar sessões sem acessar o painel

Qualquer uma destas formas funciona sozinha:

1. **Trocar uma das credenciais** no ambiente do servidor e reiniciar a aplicação. Cada sessão
   guarda uma impressão das credenciais vigentes, então todas deixam de valer na hora, sem
   script.
2. **SQL**, no banco do ambiente, por quem já tem acesso a ele:

   ```sql
   UPDATE "AdminSession" SET "revokedAt" = now(), "revokedReason" = 'manual'
   WHERE "revokedAt" IS NULL;
   ```

Sessões não são apagadas, só revogadas. A linha mais recente é o que impede reutilizar um
código TOTP antigo.

## 7. Perdi o celular / o autenticador

Não há recuperação por e-mail, de propósito. Quem administra o servidor recupera o acesso:

1. Num computador confiável: `pnpm admin:credentials --totp-only`, e cadastre o novo QR no
   novo aparelho.
2. Troque `ADMIN_TOTP_SECRET` no ambiente do servidor e reinicie a aplicação. O segredo antigo
   deixa de valer e todas as sessões abertas se encerram, inclusive uma que esteja no aparelho
   perdido.
3. Se a senha também pode ter vazado, gere as duas (`pnpm admin:credentials`) e troque as duas.

Esqueceu a senha: o mesmo caminho com `--password-only`.

## 8. Produção (Coolify)

1. **Migration:** `20261216120000_admin_auth_foundation` só **cria** duas tabelas novas
   (`AdminSession`, `AdminAuditLog`). Não altera tabela existente e não tem backfill. Ela
   entra pelo caminho normal do contêiner (`MIGRATE_ON_START`, D68), no deploy autorizado.
   Não rode à mão.
2. **Variáveis:** no Coolify, aplicação → *Environment Variables*, crie `ADMIN_PASSWORD_HASH`
   e `ADMIN_TOTP_SECRET` com os valores gerados localmente. Desmarque *Build Variable*: são só
   de runtime. Não marque nada que as exponha em log.
3. **Ordem segura:** o deploy pode ir antes das variáveis. Sem elas, o painel fica
   "Acesso indisponível" e o site segue normal. Depois de criá-las, reinicie a aplicação.
4. **Verificar:** abra `https://<domínio>/admin` (deve ir para o login), entre, confira o
   cookie `__Host-antero_admin` (HttpOnly, Secure, SameSite=Strict) nas ferramentas do
   navegador e clique em "Sair".
5. **IP do cliente:** o limite por cliente usa só o último endereço de `X-Forwarded-For`, o que
   o Traefik acrescenta: o endereço que abriu a conexão com ele. O que o cliente escreve antes
   disso é ignorado, e `X-Real-IP` não é lido. IPv6 conta por /64. Duas premissas:
   - o DNS na Cloudflare está em **"DNS only"** (conferido em 2026-12-16: a resposta vem
     direto do servidor, sem `cf-ray`). Se a nuvem laranja for ligada, todos os acessos passam a chegar com IPs da
     Cloudflare e o limite por cliente perde a precisão. Ele bloqueia mais cedo, nunca
     permite mais tentativas, mas aí um terceiro poderia bloquear o seu acesso por 15 min;
   - a aplicação **não tem porta publicada** no host e só é alcançada pelo Traefik. **Ainda não
     conferido:** verifique no Coolify que *Ports Mappings* está vazio. Com porta direta, o
     `X-Forwarded-For` seria escrito pelo cliente.

## 9. Limitações conhecidas (etapa 1)

- Conta única. Se as credenciais vazarem, a resposta é trocá-las (§7); não há como
  desabilitar uma pessoa específica.
- Quem tem a senha (vazada) consegue bloquear o login por 15 min, renováveis. É intencional:
  o alerta avisa, e trocar as credenciais encerra o problema.
- Como no máximo 2 senhas são verificadas ao mesmo tempo, um ataque distribuído por muitos
  endereços (da ordem de 2 mil, pela medição local) pode manter as duas vagas ocupadas e fazer
  o seu login responder "Muitas tentativas" enquanto durar. O site público não é afetado, e
  sessões já abertas continuam funcionando.
- Tentativas recusadas por bloqueio também são registradas: um ataque contínuo faz
  `AdminAuditLog` crescer.
- Quem compartilha o IP com você (mesma rede ou CGNAT de operadora) e erra 5 vezes bloqueia
  esse IP por 15 min.
- Sem tela de auditoria. Os registros ficam em `AdminAuditLog` e são consultados por SQL até
  uma etapa futura.
- Os registros de auditoria não expiram sozinhos. O volume esperado é pequeno.
