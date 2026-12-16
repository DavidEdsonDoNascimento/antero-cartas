# 0013 — Planos e preços pelo painel

Etapa 3 do painel administrativo (D79). O preço dos dois planos (`LIMITED` "Essencial" e
`PERMANENT` "Para Sempre") é alterado em `/admin/planos`, sem mudar código, variável do Coolify
ou fazer deploy. Vale para as novas contratações; cobranças já emitidas não mudam.

## 1. Onde o preço fica

- **Tabela `PlanPrice`** (PostgreSQL): uma linha por versão, nunca editada nem apagada.
  - Campos: `id`, `planType`, `amountCents` (inteiro), `currency` (`BRL`), `version` (1, 2, 3…
    por plano), `createdAt` e `createdBySessionId` (sessão do painel).
  - `@@unique([planType, version])`. Há também um `CHECK` de valor e versão positivos.
- **Preço vigente** de um plano = a linha de maior `version`.
- **Sem nenhuma linha** para o plano, vale o **fallback da configuração**, que é a mesma regra
  de cobrança de antes desta etapa:
  1. `PLAN_*_PRICE`, lida no servidor em tempo de execução;
  2. `NEXT_PUBLIC_PLAN_*_PRICE`, embutida no build do servidor;
  3. 1890 / 4890 no código.
- **Pedido**: `Order.amount` (centavos) continua sendo o retrato do valor e a referência da
  cobrança e do webhook. `Order.planPriceId` (opcional) aponta a versão usada e serve só para
  rastrear. Fica nulo nos pedidos antigos e nos criados com o fallback.

Código: `src/server/pricing/planPrices.ts` (leitura, usada por tudo) e
`src/server/admin/planPrices.ts` (alteração e histórico, só o painel).

## 2. Como consultar

- **No painel**: `/admin/planos` mostra o preço atual, a origem ("definido no painel em…" ou
  "valor da configuração") e as 20 últimas alterações.
- **Público**: `GET /api/plans`, com `cache-control: no-store`, devolve só
  `{ type, amountCents, currency }` de cada plano. Não expõe versão, id, datas nem auditoria.
- **SQL (leitura)**:
  ```sql
  SELECT DISTINCT ON ("planType") "planType", version, "amountCents", "createdAt"
  FROM "PlanPrice" ORDER BY "planType", version DESC;
  ```
  Sem linha para um plano, o preço é o do fallback.

## 3. Como alterar

1. Entre em `/admin/planos`.
2. No plano desejado, digite o novo valor em reais (ex.: `24,90`) e toque em **Salvar
   alteração**.
3. Confira a frase de confirmação ("Alterar o preço do plano Essencial de R$ 18,90 para
   R$ 24,90?") e toque em **Confirmar**.

Regras do servidor (`POST /api/admin/plan-prices`):

- Exige sessão administrativa (`requireAdminApi`) e passa pela proteção de origem/CSRF das
  mutações do painel: `Origin` igual ao site, `Sec-Fetch-Site` same-origin, corpo JSON e cookie
  `SameSite=Strict`. Também respeita o modo de manutenção.
- Corpo estrito com `planType`, `amountCents` (inteiro) e `expectedVersion`. Qualquer outro
  campo (moeda, id, versão nova, sessão, data) é recusado com 400.
- O valor precisa estar entre R$ 5,00 e R$ 500,00 (`PLAN_PRICE_MIN_CENTS`/`MAX` em
  `config/plans.ts`). Os limites barram erro de digitação; mudá-los exige deploy.
- **Concorrência**: grava a versão `expectedVersion + 1` só se `expectedVersion` ainda for a
  vigente. Duas abas salvando ao mesmo tempo disputam o mesmo número no índice único: uma grava
  e a outra recebe 409 ("alterado em outra aba ou sessão") e vê o valor novo.
- **Duplo clique ou retry**: a mesma sessão enviando o mesmo valor para a versão que acabou de
  ser gravada recebe sucesso (`alreadyApplied`) sem criar outra versão.
- Repetir o preço vigente é recusado. Exceção: enquanto o plano ainda usa o fallback, salvar o
  mesmo valor o **registra** no banco (versão 1).

## 4. Integridade do checkout e dos pagamentos

O servidor define o valor. O navegador só envia `expectedAmountCents`, o valor que mostrou, e
ele serve para detectar tela desatualizada, nunca para cobrar.

**Pedido novo**: recebe o preço vigente e a versão (`createOrder`).

**Pedido `PENDING` que volta ao checkout** (`pendingChargeState` em `orderService.ts`):

| Situação | Resultado |
|---|---|
| Mesmo plano, valor = preço vigente | Reaproveita o pedido |
| Mesmo plano, valor antigo, **sem cobrança viva** | O mesmo pedido passa ao preço vigente (atualização atômica e condicional) |
| Mesmo plano, valor antigo, **Pix válido ou cartão em andamento/aguardando webhook** | Mantém o pedido e o valor original; a tela avisa que o valor foi mantido |
| Outro plano, sem cobrança viva | O mesmo pedido passa ao novo plano e ao preço dele (nenhum pedido a mais fica pagável) |
| Outro plano, cartão em andamento ou Pix sendo criado | 409: aguarde a confirmação antes de trocar |
| Outro plano, Pix gerado | Pedido novo; o Pix antigo fica intocado (comportamento anterior) |

"Sem cobrança viva" significa nenhuma reserva ou chave de idempotência de Pix ou cartão
gravada, nenhum cartão aguardando o webhook e nenhum Pix válido. Um Pix só conta como vencido
10 minutos depois do vencimento informado pelo Mercado Pago (`PIX_REPRICE_GRACE_MS`).

Proteções adicionais:

- **Tela desatualizada**: se `expectedAmountCents` diverge do valor que seria cobrado num
  pedido novo ou atualizado, o servidor responde 409 `price_changed` e não grava nada. O checkout
  recarrega o preço e mostra "O preço do plano X mudou de R$ A para R$ B". A pessoa confirma de
  novo se quiser.
- **Reserva amarrada ao valor**: a reserva de Pix e a de cartão gravam a cobrança com o valor
  lido no momento da reserva (`amount` no `WHERE` do `updateMany`). Uma atualização de preço só
  acontece sem reserva viva. Assim, o valor de uma cobrança em andamento nunca muda.
- **Cartão**: o formulário envia o valor que mostrou. Se o pedido mudou de valor em outra aba,
  a resposta é 409 `price_changed` antes de reservar ou cobrar.
- **Webhook**: continua comparando o valor do Mercado Pago com `Order.amount`. Um Pix emitido
  com o preço antigo é aprovado normalmente. Um valor diferente do pedido continua recusado.
- Pedidos pagos, reembolsados ou com chargeback, prazos e planos de cartinhas publicadas não
  são tocados.

## 5. Como o site recebe o preço

- **Landing (`/`)**: renderizada a cada requisição (`force-dynamic`), lê o preço do servidor.
  Sem banco, o card mostra "Valor no checkout" em vez de inventar um número.
- **Criador (`StepPlan`) e checkout**: buscam `GET /api/plans` ao abrir. Enquanto carrega, ou se
  falhar, não mostram valor e oferecem "Tentar de novo". O checkout não deixa enviar sem preço.
- **Depois de criado o pedido**: a escolha de pagamento, o Pix e o cartão mostram
  `order.amount`, o valor do **pedido**, e não o preço vigente.
- O catálogo `config/plans.ts` (nome, itens, prazo) não tem mais preço. Nenhum valor fica
  embutido no JavaScript do navegador nem no HTML prerenderizado (conferido no build).

## 6. Auditoria

No `AdminAuditLog`, na mesma transação da versão:

- `plan_price_changed`, com `targetType=plan_price`, `targetId=<id da versão>`, `sessionId` e
  `metadata`: `result=created`, `planType`, `fromCents`, `fromSource` (`config`|`database`),
  `fromVersion`, `toCents`, `toVersion` e `currency`.
- `plan_price_change_rejected` (fora da transação), com `result=version_conflict` ou
  `already_applied`, o valor pedido e a versão esperada e a vigente.

Não grava senha, token, cookie nem dado de pagamento. Valores inválidos são recusados antes de
chegar ao serviço e não geram auditoria.

## 7. Rollback

- **Voltar um preço**: cadastre o valor anterior no painel. É uma versão nova; o histórico fica
  completo.
- **Voltar ao fallback da configuração** (raro): `DELETE FROM "PlanPrice" WHERE "planType" = '…'`.
  `Order.planPriceId` vira `NULL` (`ON DELETE SET NULL`); `Order.amount` não muda. Isso apaga
  histórico, então prefira o item acima.
- **Voltar a imagem anterior**: é compatível. Ela ignora a tabela e a coluna nova (que aceita
  NULL) e volta a cobrar o fallback da configuração. Confira se `PLAN_*_PRICE` no Coolify tem o
  valor que deve ser cobrado nesse caso. Pedidos criados com preço do painel mantêm o próprio
  `amount` e o webhook os aprova normalmente.
- **Migration**: é aditiva. Não é preciso desfazê-la para voltar a imagem.

## 8. Variáveis antigas

| Variável | Uso agora |
|---|---|
| `PLAN_LIMITED_PRICE`, `PLAN_PERMANENT_PRICE` | Fallback do servidor enquanto o plano não tiver versão no painel |
| `NEXT_PUBLIC_PLAN_LIMITED_PRICE`, `NEXT_PUBLIC_PLAN_PERMANENT_PRICE` | Segundo nível do fallback, embutido no build **do servidor**; nenhuma tela as usa |
| `*_DURATION_DAYS` | Sem mudança (prazo do Essencial) |

**Quando remover**: depois que os **dois** planos tiverem versão cadastrada no painel em
produção. Com isso, nenhuma das quatro variáveis de preço é lida. Remova
`NEXT_PUBLIC_PLAN_*_PRICE` dos ARGs (`Dockerfile`, `docker/build-app.sh`, workflow) e das
variáveis do GitHub/Coolify numa mudança separada. Mantenha `PLAN_*_PRICE` até não precisar
mais de rollback para uma imagem anterior a esta etapa.

## 9. Implantação no Coolify (checklist)

O merge na `master` implanta sozinho e o contêiner aplica as migrations na inicialização
(`scripts/migrateDeploy.mjs`).

**Antes do merge**
- [ ] Anote o preço **realmente cobrado hoje**: o valor de `Order.amount` dos últimos pedidos
      pagos de cada plano, ou `PLAN_*_PRICE` no Coolify. Não presuma 18,90/48,90.
- [ ] Confira que a migration `20261218120000_admin_plan_pricing` só cria `PlanPrice` e a coluna
      `Order.planPriceId`. Ela não insere preço nem altera linhas.
- [ ] Backup recente do banco (rotina do Coolify).

**Depois do deploy**
- [ ] Log do contêiner: migration aplicada e health check verde.
- [ ] Abra `/` e `/api/plans`: os valores precisam ser os mesmos de antes, ainda do fallback.
- [ ] Entre em `/admin/planos`. Os dois planos aparecem como "Valor da configuração do servidor"
      com o valor anotado.
- [ ] Registre os preços atuais no painel. Digite o mesmo valor em cada plano e confirme
      ("Registrar no painel o preço atual…"). A partir daí, o banco manda.
- [ ] Confira `/`, o passo "Finalizar" do criador e o checkout: mesmos valores.
- [ ] Só altere um preço de verdade quando quiser, e confira de novo a landing e o checkout.
- [ ] Nenhum pagamento de teste é necessário: o webhook continua comparando com `Order.amount`.

**Se algo der errado**: volte a imagem anterior pelo Coolify (seção 7). A migration pode
ficar.

## 10. Limitações conhecidas

- Quem tem um **Pix válido** de valor antigo, ao voltar ao checkout, segue com aquele valor até
  o Pix vencer (validade padrão do Mercado Pago). A tela avisa. Se o preço caiu, a pessoa paga o
  valor antigo ou espera vencer.
- **Trocar de plano com um Pix válido** cria outro pedido, como antes, e o Pix antigo continua
  pagável. É um risco de cobrança duplicada que já existia e que o card "Vendas" do dashboard
  sinaliza.
- Abas abertas antes do deploy não enviam `expectedAmountCents`. Elas continuam funcionando, e
  a tela de pagamento mostra o valor do pedido.
- Sem agendamento, cupons ou desconto (fora do escopo).
