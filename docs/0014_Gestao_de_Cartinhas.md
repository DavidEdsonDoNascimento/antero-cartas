# 0014 — Gestão de cartinhas pelo painel

Etapa 4 do painel administrativo (D80). Esta entrega é **só leitura**: listar, buscar e ver os
detalhes e o histórico de qualquer cartinha. A edição de texto, fotos e música foi investigada
(seções 6 a 9) e fica para PRs separados (seção 10).

## 1. Telas

- **`/admin/cartinhas`**: todas as cartinhas, de qualquer estado (rascunho, aguardando
  pagamento, publicadas, expiradas, com acesso suspenso). Cada linha mostra título,
  destinatário, comprador (nome e e-mail, quando há pedido), criação, última escrita, plano,
  situação da cartinha, situação do pagamento, quantidade de fotos e se tem música. A mensagem
  não aparece na lista.
- **`/admin/cartinhas/[id]`**: conteúdo completo, fotos na ordem, plano e publicação, cliente e
  pedidos, prévia e histórico.
- Navegação do painel: Visão geral · Cartinhas · Planos e preços.

## 2. Busca, filtros e paginação

- **Busca** (`q`), até 200 caracteres:
  - trecho, sem diferenciar maiúsculas: título, destinatário, remetente, nome e e-mail do
    comprador (a partir de 2 caracteres);
  - exata: id da cartinha, slug, `publicId`, id do pedido, id do pagamento no Mercado Pago;
  - URL colada: `/c/{slug}`, `/presente/{publicId}`, `/pedido/{orderId}`, `/checkout/{cartId}`
    e `/admin/cartinhas/{id}` viram busca exata no campo certo.
- **Situação** (`situacao`): todas, rascunhos, aguardando pagamento, publicadas no prazo,
  expiradas, acesso suspenso (estorno).
- **Pagamento** (`pagamento`): qualquer, sem pedido, pendente, pago, reembolsado ou chargeback,
  recusado/expirado/cancelado.
- **Ordem** (`ordem`): criadas mais recentes (padrão), mais antigas, atualizadas mais recentes.
- **Paginação** no banco, 20 por página (`pagina`), com `count` + `skip/take` e desempate por
  `id`. Página além do fim mostra a última.
- Tudo é um formulário GET sem JavaScript: o resultado fica na URL. A query string não vai para
  o analytics (`/admin` é excluído) nem para o Sentry (query descartada).

Código: `src/server/admin/carts/query.ts` (parâmetros, puro) e `list.ts` (consulta).

## 3. Situação da cartinha e do pagamento

`Cart.status` só recebe três valores no código: `DRAFT` (criação), `AWAITING_PAYMENT` (primeiro
pedido, na mesma transação) e `PUBLISHED` (pagamento aprovado). `PAID`, `EXPIRED` e `CANCELLED`
existem no enum e nunca são gravados; se aparecerem, a tela mostra como estão.

Duas situações são **calculadas** na leitura, com as mesmas regras da rota pública
(`getPublicCart`), e nunca gravadas:

| Situação | Regra | O que `/c/{slug}` faz |
|---|---|---|
| Publicada · expirada | `PUBLISHED` e `expiresAt` no passado (`isExpired`) | "Esta cartinha expirou" |
| Publicada · acesso suspenso | `PUBLISHED`, nenhum pedido `PAID` e algum `REFUNDED`/`CHARGED_BACK` (`reversedStatusFrom`) | "Cartinha não encontrada" |

Situação financeira (uma cartinha pode ter vários pedidos): pago > chargeback > reembolsado >
pendente > sem pagamento aprovado > sem pedido. Mais de um pedido `PAID` aparece como cobrança
duplicada. Pagamento de teste (`provider = "mock"`) leva o selo "teste". O filtro em SQL
(`paymentWhere`) e o resumo (`summarizePayment`) seguem a mesma regra e são testados juntos.

## 4. Dados exibidos e omitidos

Exibidos: conteúdo da carta, música, fotos (URL, tamanho, dimensões, enquadramento), plano,
validade, links públicos, nome e e-mail do comprador, pedidos (status, valor, meio, datas, id do
pedido, id no Mercado Pago, versão de preço), notificações do Mercado Pago (status e horário) e
e-mails enviados (tipo, situação, horário).

Nunca saem do servidor: `editTokenHash` (omitido na própria consulta), CPF, telefone, QR Code e
copia-e-cola do Pix, chaves de idempotência, impressão do token do cartão, corpo dos e-mails e a
chave de storage das fotos.

## 5. Prévia e histórico

**Prévia.** Renderizada dentro da página protegida com os componentes do editor:
`LetterPreview` (estilos 2.0) ou `CardPreview` (cartas legadas, `presentation` NULL), em modo
prévia (fotos paradas, música só indicada, nada toca). A cartinha passa por `previewCartFrom`,
que zera id, slug, `publicId`, plano, datas e chave de storage. **Não há rota nova**: uma
cartinha não publicada continua sem endereço público e `/c/` e `/presente/` não mudaram.

**Histórico.** Montado só com o que o banco guarda (`src/server/admin/carts/history.ts`):

| Fato | Fonte | Certeza |
|---|---|---|
| Criação | `Cart.createdAt` | registrado |
| Fotos atuais e data de envio | `CartMedia.createdAt` | registrado |
| Entrou em pagamento | `createdAt` do primeiro pedido | inferido |
| Pedido criado (plano, valor, meio) | `Order.createdAt` | registrado |
| Pix/cartão gerado | `Order.providerPaymentId` (sem horário) | inferido |
| Notificação do Mercado Pago | `PaymentEvent.createdAt` + `rawStatus` | registrado |
| Pagamento aprovado | `Order.paidAt` | registrado |
| Reembolso/chargeback | notificação com `refunded`/`charged_back`; sem ela, sem horário | registrado / inferido |
| Recusado, expirado, cancelado | `Order.status` (sem horário) | inferido |
| E-mail ao comprador | `EmailDelivery.sentAt` | registrado |
| Publicação | `Cart.publishedAt` (= aprovação) | registrado |
| Fim do prazo | `Cart.expiresAt` | registrado (passado) / previsto |
| Ações administrativas | `AdminAuditLog` com `targetType` `cart` ou `order` | registrado |
| Última escrita | `Cart.updatedAt` (não diz o que mudou) | registrado |

**O sistema não registra:** as edições do cliente durante a criação (só o horário da última
escrita), fotos removidas ou trocadas e mudanças de ordem, quando a cobrança foi gerada, quando
um reembolso aconteceu sem notificação registrada e quem abriu a carta. A tela diz isso
explicitamente. Hoje não há nenhuma ação administrativa sobre cartinhas; a consulta ao
`AdminAuditLog` já está pronta para as próximas etapas.

## 6. Arquitetura recomendada para as edições

Princípios comuns às três edições:

1. **Rotas próprias do painel** (`/api/admin/carts/[id]/…`), com `requireAdminApi(req)` e
   `assertSameOriginMutation`, `no-store`, e o mesmo `adminWiring.test.ts`. Nunca reaproveitar
   as rotas do cliente: elas autorizam por token de edição e só aceitam `DRAFT`/`AWAITING_PAYMENT`.
2. **Reaproveitar o núcleo, não a autorização.** Extrair de `cartService` funções internas sem
   autorização (gravar texto, gravar foto, remover foto, reordenar, gravar música) que recebem o
   cliente de transação. As funções do cliente continuam com token + `requireEditable`; as do
   painel ficam em `src/server/admin/carts/` com a regra de elegibilidade, a sessão e a auditoria.
3. **Elegibilidade inicial:** `status = PUBLISHED` e acesso público ativo (nem expirada nem
   suspensa). Rascunhos e cartinhas aguardando pagamento ficam com o cliente: o autosave dele
   usa a versão (`clientUpdatedAt`) e uma edição do painel no meio faria o editor do cliente
   receber 409. Expiradas e suspensas ficam só leitura até haver um motivo de negócio.
4. **Concorrência otimista:** o formulário envia o `updatedAt` que estava vendo
   (`expectedUpdatedAt`) e a escrita é um `updateMany` condicionado a ele e ao status, como
   `updateDraft` já faz. 0 linhas = 409 com os dados atuais. Fotos usam a mesma trava (a escrita
   em `CartMedia` atualiza `Cart.updatedAt` na mesma transação).
5. **Auditoria na mesma transação** (`recordAdminAudit`), sem conteúdo (seção 6.1).
6. **Nunca tocar** em `slug`, `publicId`, `status`, `planType`, `publishedAt`, `expiresAt`,
   pedidos ou pagamentos: o `data` da escrita é montado de uma lista fechada de campos.
7. **Sem republicação nem cache para invalidar:** `/c/[slug]`, `/presente/[id]`, a foto e a
   imagem social da prévia são dinâmicas (`force-dynamic`). A mudança aparece na próxima
   visita. O que não muda: o e-mail já enviado ao comprador e os cartões de link já gerados por
   WhatsApp/Instagram (cache deles).

### 6.1 Auditoria mínima

Reaproveitar `AdminAuditLog` (sem migration):

| `action` | `targetType`/`targetId` | `metadata` (só valores simples) |
|---|---|---|
| `cart_text_updated` | `cart` / id | `fields` (nomes, separados por vírgula), `lengthsBefore`/`lengthsAfter`, `fromVersion`/`toVersion` (`updatedAt`) |
| `cart_photo_added` | `cart` / id | `mediaId`, `position`, `sizeBytes`, `mimeType` |
| `cart_photo_replaced` | `cart` / id | `oldMediaId`, `newMediaId`, `position` |
| `cart_photo_removed` | `cart` / id | `mediaId`, `position`, `storageDeleted` (true/false) |
| `cart_photos_reordered` | `cart` / id | `order` (ids, separados por vírgula) |
| `cart_music_changed` | `cart` / id | `fromVideoId`, `toVideoId` (ids públicos do YouTube), `source` |
| `cart_edit_rejected` | `cart` / id | `reason` (`version_conflict`, `not_eligible`, `limit_reached`…) |

Nunca gravar o texto antigo ou novo, nomes, e-mails ou URLs de foto no log.

**Decisão pendente (do dono):** guardar uma cópia do texto anterior para desfazer. Se for
desejado, uma tabela própria `CartRevision` (cartId, sessão, campos anteriores em JSON, criada
em) com acesso só pelo painel e expurgo automático (ex.: 90 dias) é melhor do que colocar
conteúdo no `AdminAuditLog`, que é trilha permanente. Sem essa tabela, uma edição errada só se
desfaz digitando de novo.

**Eventos do cliente:** não recomendados agora. O suporte precisa principalmente do estado
atual, que a tela já mostra. Se um dia for útil, uma tabela `CartEvent` só com tipo e horário
(`photo_added`, `photo_removed`, `music_changed`, `checkout_started`), sem conteúdo, resolve
"o cliente diz que tinha 4 fotos". Custo: uma escrita a mais em cada ação do editor.

## 7. Diagnóstico — edição de texto

| Campo | Pode editar? | Limite (`LIMITS`, Zod) | Observação |
|---|---|---|---|
| Título | sim | 80 | Precisa continuar não vazio (`assertPublishable`). Aparece no e-mail já enviado (não muda). |
| Mensagem | sim | 1200 | Não vazia. Com `sharePreviewVersion = 1`, o começo dela aparece em `/presente/`: a edição muda a prévia pública. |
| Destinatário (nome) | sim | 40 | Aparece no envelope fechado e em `/presente/` (primeiro nome). |
| Remetente | sim | 40 | Opcional desde a 1.1. |
| Assinatura | sim | 60 | Opcional. |
| Ocasião | sim | 60 | Lista de `occasions` (o schema hoje aceita texto livre; o painel deve oferecer a lista). |
| Tipo de destinatário | sim, com cuidado | enum | Obrigatório para publicar; não pode virar nulo. |

- **Validação:** um schema próprio do painel com os mesmos `LIMITS` (reutilizando os campos de
  `draftUpdateSchema` via `.pick`), `.strict()`, e o servidor recusando título/mensagem vazios.
- **Apresentação nos temas:** os limites são os mesmos do editor, então a folha comporta o
  texto em todos os estilos e no legado. O formulário do painel deve mostrar a prévia ao vivo
  com o mesmo `LetterPreview`/`CardPreview` antes de salvar.
- **Conflitos:** o cliente não edita carta publicada, então o conflito real é entre duas abas
  do painel; a versão (`expectedUpdatedAt`) resolve.

## 8. Diagnóstico — fotos

**Fluxo atual:**

1. **Navegador** (`src/lib/image.ts`): lê o arquivo uma vez, confere os bytes mágicos
   (JPG/PNG/WEBP), reduz para no máximo 1400 px e recodifica em JPEG 0,72. Se a compressão
   falha (Android), envia o original. Gera um `uploadId` (UUID) por foto.
2. **Rota** `POST /api/carts/[id]/media` (multipart) → `cartService.addMedia`: token de edição,
   status editável, `uploadId` idempotente, até 10 MB, bytes mágicos de novo no servidor, limite
   de fotos (`MAX_CART_PHOTOS`, padrão 6), chave `carts/{cartId}/{uploadId}_{uuid}.{ext}`,
   `put` no storage e depois `CartMedia.create` com `position = count`.
3. **Storage** (`StorageProvider`): disco local (`.data/uploads` ou volume no Coolify, servido
   por `/api/media`) ou Supabase (bucket público sem listagem). Chave validada por
   `STORAGE_KEY_RE`. Cache de 1 ano, imutável: cada arquivo tem chave única e nunca é reescrito.
4. **URL** (`resolveMediaUrl`): a gravada em `CartMedia.url` (padrão) ou derivada da chave
   (`MEDIA_URL_STRATEGY=storage_key`).
5. **Remoção** (`removeMedia`): apaga a linha e renumera as posições numa transação; depois
   apaga o arquivo em best-effort (D43).
6. **Ordem** (`reorderMedia`): reescreve `position`. A posição 0 é a capa e a foto de
   `/presente/`.
7. **Enquadramento** (`focalX`, `focalY`, `zoom`): preso ao id da foto, sobrevive à
   reordenação. `PhotoCarousel` aplica `framingStyle` na prévia, em `/c/` (com passagem
   automática) e no legado.
8. **`/presente/{id}/foto`**: lê a primeira foto, recodifica sem metadados com `sharp` e serve com
   cache privado de 10 minutos.

**Pontos frágeis existentes (valem também para o painel):**

- A contagem do limite e a criação não são atômicas: dois envios simultâneos podem passar de 6.
- `put` antes do `create`: se o banco falhar, o arquivo fica órfão. Na remoção, se o storage
  falhar, também.
- O arquivo original (quando a compressão falha) é guardado com EXIF/GPS; só a foto da
  `/presente/` é limpa.
- A URL de uma foto removida continua no cache de quem já a abriu (1 ano, imutável).

**Proposta para o painel:**

- **Reaproveitar:** a preparação no navegador (`preparePhoto`/`readPhotoFile` de
  `src/lib/image.ts`), `sniffImageMime`, `getStorage()`, `STORAGE_KEY_RE`, a idempotência por
  `uploadId`, `PhotoFramingDialog` (props `src`/`framing`/`onSave`, sem token) e o
  `PhotoCarousel` na prévia. Novo só o cliente HTTP do painel (sem token, com cookie) e a rota.
- **Adicionar:** validar → recodificar no servidor com `sharp` (tira EXIF, limita a 1400 px; o
  admin recebe fotos de várias origens) → `put` → transação que trava a linha da cartinha
  (`SELECT … FOR UPDATE`), confere status, versão e limite, cria a foto na última posição,
  atualiza `Cart.updatedAt` e grava a auditoria. Se a transação falhar, apagar o arquivo recém
  gravado.
- **Substituir:** gravar o arquivo novo primeiro; na transação, criar a foto nova na mesma
  posição (sem enquadramento) e apagar a linha antiga; depois apagar o arquivo antigo em
  best-effort. Qualquer falha antes do commit deixa a foto antiga intacta. Depois de trocar,
  oferecer o `PhotoFramingDialog`.
- **Excluir:** mesma ordem de hoje (banco, depois storage), com auditoria e confirmação na tela.
  Avisar quando a foto for a capa (muda a prévia `/presente/`). Cartinha sem foto é válida.
- **Reordenar:** viável e simples (`reorderMedia` já existe); entra com a versão.
- **Órfãos:** script de conciliação, primeiro só relatório (`--dry-run`), comparando as chaves
  de `carts/{id}/` no storage com `CartMedia.storageKey`. No disco é um `readdir`; no Supabase,
  a API de listagem com a service key (só no servidor).

## 9. Diagnóstico — música

- **Seleção no criador** (`MusicPicker`): busca via `GET /api/youtube/search` (chave da API só
  no servidor, `videoEmbeddable=true`, `safeSearch=moderate`, modo mock local) ou link colado
  (`extractYouTubeId`). Props `cart` + `update(patch)`: dá para usar no painel com um estado
  local e um botão "Salvar".
- **Campos:** `musicVideoId`, `musicUrl`, `musicTitle`, `musicChannelTitle`,
  `musicThumbnailUrl`, `musicSource` (`SEARCH`/`MANUAL`). `null` em `musicVideoId` = sem música.
- **Player:** `OpenCardMusic` monta o iframe `youtube.com/embed/{id}?autoplay=1` só depois do
  gesto de abrir o envelope (autoplay permitido pelo navegador). A prévia do editor e a do
  painel só indicam a faixa.
- **Validação atual:** `musicSchema` (id de 11 caracteres, URL até 300, título e canal até 200,
  miniatura até 500). A miniatura aceita qualquer URL (a CSP só exibe `i.ytimg.com`) e o link
  colado não confere se o vídeo existe ou permite incorporação.
- **Adicionar, trocar e remover:** os três funcionam com os campos atuais e o
  `buildUpdateData` existente (`music: null` limpa tudo). Cartas legadas e 2.0 já tratam a
  presença ou ausência de música (selo, flutuante, `/presente/` com "tem música").
- **Cache:** nada a invalidar (rotas dinâmicas). O cartão de link já compartilhado não muda.
- **Proposta:** rota `PUT /api/admin/carts/[id]/music` com `{ music | null, expectedUpdatedAt }`;
  o servidor recalcula `musicUrl` e `musicThumbnailUrl` a partir do `videoId` (não confia no
  cliente). Para link colado, conferir no servidor pelo oEmbed do YouTube se o vídeo existe
  (falha = aviso, não bloqueio). Na tela: a faixa atual, o `MusicPicker` e um player de teste
  (embed, só com clique) antes de salvar.

## 10. Plano de PRs independentes

| PR | Conteúdo | Depende de |
|---|---|---|
| 5.1 | Núcleo de mutação sem autorização extraído do `cartService` (sem mudar comportamento), elegibilidade, `expectedUpdatedAt`, ações de auditoria novas | — |
| 5.2 | Edição de texto: `PATCH /api/admin/carts/[id]/content`, formulário com prévia ao vivo | 5.1 |
| 5.3 | Música: `PUT /api/admin/carts/[id]/music`, `MusicPicker` no painel | 5.1 |
| 5.4 | Fotos: adicionar e excluir (com `sharp` no servidor e limpeza do arquivo em falha) + script de conciliação de órfãos (`--dry-run`) | 5.1 |
| 5.5 | Fotos: substituir, reordenar e enquadrar | 5.4 |
| (opcional) | `CartRevision` para desfazer edição de texto (migration aditiva) | decisão do dono |

Nenhum deles precisa de migration, exceto o opcional.

## 11. Limitações conhecidas

- A busca por trecho usa `ILIKE '%…%'` sem índice (varredura da tabela). Com o volume atual é
  instantâneo; acima de dezenas de milhares de cartinhas, criar índice `pg_trgm`.
- A busca fica na URL (`?q=e-mail`): vai para o histórico do navegador do administrador. Não
  sai para terceiros (analytics exclui `/admin`; Sentry descarta a query; `Referrer-Policy`
  `strict-origin-when-cross-origin`).
- Abrir o link `/c/` pelo painel conta como uma abertura comum (evento de analytics sem dado
  pessoal).
- Visualizar uma cartinha não é auditado (é leitura). Se for exigido registrar acesso a dados
  pessoais, um `cart_viewed` no `AdminAuditLog` é simples, mas é escrita em GET.
