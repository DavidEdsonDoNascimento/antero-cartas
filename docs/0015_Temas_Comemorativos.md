# 0015 — Temas comemorativos: fundação (Natal e Ano-Novo)

Decisão D81 (docs/0004). Investigação e direção criativa aprovadas em 2026-12-16 (relatório em
`claude-reports/latest.md`, fora do Git). Este documento cobre o **PR 1, a fundação**: os temas
ficam registrados e protegidos, **sem nenhuma mudança visível para o cliente**. O visual de cada
tema vem em PRs próprios (seção 7).

## 1. Objetivo

Preparar o registro de estilos (`src/content/presentation/presets.ts`) e os componentes da
apresentação para receber dois estilos novos, sem mudar os cinco já publicados e sem liberar
nada incompleto:

| Nome público | Conceito | Id imutável | Situação |
|---|---|---|---|
| Natal | Laço de Presente: envelope kraft com fita de cetim e laço | `natal-laco` | `ready: false` |
| Ano-Novo | Primeiro Amanhecer: envelope pérola, céu noturno, fogo dourado, amanhecer | `ano-novo-amanhecer` | `ready: false` |

A arquitetura é a alternativa D da investigação: estilos completos no registro existente, com
pontos de extensão opcionais. Nada de camada separada nem de migration.

## 2. O que foi registrado

- `PRESENTATION_IDS` ganhou `natal-laco` e `ano-novo-amanhecer` **no fim**. Os cinco publicados
  mantêm nome e posição (teste `presets.test.ts`).
- `EFFECT_IDS` ganhou `estrelas` (Estrelas de papel), `neve` (Neve de papel) e `confete`
  (Confete de papel), também no fim. São **reservados**: `EffectsLayer` ainda não os desenha
  (`RENDERED_EFFECTS`) e nenhum estilo publicado os oferece.
- Efeitos permitidos: Natal `none | estrelas | neve | brilho`; Ano-Novo `none | confete | brilho`.
  O padrão provisório dos dois é `brilho` (já existe); o definitivo sai do PR visual.
  "Sem efeito" desliga só as partículas, nunca a animação característica do tema.
- Paletas provisórias, aprovadas no teste de contraste WCAG que roda sobre todos os presets.
  Serão revistas no PR visual (o id não muda; as cores, enquanto `ready: false`, podem mudar).
- `legacyTheme`: Natal → `celebracao`, Ano-Novo → `elegante` (aparência parecida se a aplicação
  voltar a uma versão sem estilos 2.0).

## 3. Pontos de extensão

Todos opcionais. Sem eles, o HTML dos cinco estilos é o mesmo de antes (seção 6).

| Onde | O quê | Padrão |
|---|---|---|
| `PresentationPreset.opening?.ms` | duração da abertura do estilo (até `MAX_OPENING_MS` = 2600) | `DEFAULT_OPENING_MS` = 1900, via `openingMs(preset)` |
| `PresentationPreset.group?` | agrupamento no seletor; `"fim-de-ano"` mostra o selo "Fim de ano" (`PRESET_GROUP_LABELS`) | sem selo |
| `EnvelopePalette.shade?` | sombra interna do forro e da aba | `#1c0710` |
| `EnvelopePalette.labelInk?` | cor do "Para Ana" no envelope (CSS `--ps-env-label`) | `#5a1e33` |
| `Envelope` prop `dressing?` | enfeite sobre o envelope fechado (fita, laço, etiqueta) em `.ps-dressing`: depois da aba externa e antes do lacre, `z-index: 6`, `pointer-events: none` | não renderiza nada |
| Raiz `.ps` de `RecipientExperience` | `data-style={id}` e `data-stage="closed" \| "opening" \| "open"` | — |
| Raiz de `PublicGiftView` | `data-style={id}` e `data-stage="open"` | — |
| Raiz de `LetterPreview` e da miniatura do seletor | `data-style={id}` | — |
| `PICKER_ORDER` | ordem do seletor, separada dos ids gravados: Papel e Luz, Natal, Ano-Novo, Romântico, Romântico Noturno, Floral, Delicado | — |

Com `data-style`/`data-stage` na raiz, o CSS de um tema pode animar cena e enfeite a partir do
estado da abertura (`.ps[data-style="natal-laco"][data-stage="opening"] …`), embora a cena seja
renderizada no servidor e não receba o estado. O palco continua com o `data-state` de sempre.

A geometria do botão do envelope (`.ps-stage__hit`, z 8) e o lacre (z 7) não mudaram.
`Scene` e as cores de `EffectsLayer` passaram a aceitar estilo sem desenho (`Partial`), caindo
no Papel e Luz; um teste exige desenho completo em todo estilo `ready`.

## 4. Proteção dos estilos não liberados

- **Editor:** `selectablePresets()` só devolve estilos `ready`, na ordem de `PICKER_ORDER`. Nada
  aparece como "em breve" ou desabilitado.
- **Servidor:** o Zod aceita todo id registrado (`z.enum(PRESENTATION_IDS)`), então a regra vive
  no serviço. `cartService.assertPresentationSelectable` roda nos dois caminhos que gravam estilo:
  - `createDraft` (POST `/api/carts`, patch inicial);
  - `updateDraft` (PATCH `/api/carts/[id]`, autosave), antes da escrita.
  Escolher um estilo com `ready: false` responde 400 `invalid` ("Este estilo ainda não está
  disponível.") e nada é gravado. **Reenviar o estilo que a carta já tem não é escolher**: o
  autosave manda o patch inteiro, e um rascunho cujo estilo deixe de estar pronto continua
  salvando o texto.
- Nenhum outro caminho grava `presentation`: pedido, pagamento, publicação e painel não tocam no
  campo (o painel é só leitura, D80).
- Leitura não depende de `ready`: `resolveExperience` abre um id registrado com o próprio preset.
  Assim, uma carta paga com um tema que um dia seja retirado do seletor continua abrindo igual.

## 5. Compatibilidade

- **Sem migration:** `Cart.presentation` é `String?` e `presentationOptions` é `Json?` com
  `v: 1`. Tipos e Zod derivam das constantes.
- Cartas legadas (`presentation` NULL) continuam no `CardExperience`, sem mudança.
- Cartas 2.0 guardam ids que não mudaram; tokens dos cinco estilos travados por fixture.
- `/c/`, `/presente/` e a imagem social não mudaram de contrato. O DTO público continua fechado.

### Rollback

- **Para antes deste PR:** os ids novos não podem ter sido gravados (nunca ficaram prontos),
  então nada a fazer.
- **Depois que um tema for liberado:** voltar para uma versão que tenha esta fundação é seguro: o
  id é conhecido, o servidor recusa novas escolhas (`ready: false` lá), e cartas já gravadas
  abrem com o preset registrado (cena do Papel e Luz até o desenho existir naquela versão).
- **Versão anterior a esta fundação recebendo um id novo** (comportamento conferido no código da
  master): `getPreset` cai no Papel e Luz e `resolveExperience` abre a carta pelo renderizador
  novo, sem erro; o efeito desconhecido é descartado por `parsePresentationOptions`. O autosave
  de um rascunho com o id novo seria recusado pelo Zod antigo. Por isso esta fundação precisa
  estar em produção **antes** de qualquer tema ficar pronto.

## 6. Testes adicionados

| Arquivo | Cobre |
|---|---|
| `src/content/presentation/presets.test.ts` | ids novos no fim, publicados imutáveis, `ready: false`, `isSelectablePresentation`, `PICKER_ORDER`, padrões dos campos novos (1900 ms, sem grupo/sombra/rótulo), teto da abertura, estilo `ready` só com cena + cores + efeitos desenhados, efeitos reservados fora dos publicados, tokens dos cinco iguais à fixture `__fixtures__/published-presets.json` |
| `src/components/presentation/publishedStyles.test.tsx` | HTML de cena, envelope e efeitos dos cinco estilos igual a `__fixtures__/style-*.html` (gravado na master antes da fundação); `dressing`, `shade` e `labelInk`; estilos sem desenho; raiz da prévia pública |
| `src/styles/presentation.test.ts` | `.ps-dressing` (z 6, sem toque), cor do rótulo com o padrão; `data-style` só por igualdade exata com id registrado, um estilo por seletor, sem `:not`; regras dos cinco estilos iguais a `src/styles/__fixtures__/published-style-rules.css` |
| `src/components/presentation/RecipientExperience.test.tsx` | `data-style`/`data-stage` (closed → opening → open, movimento reduzido), 1900 ms nos cinco, duração própria respeitada |
| `src/components/create/StylePicker.test.tsx` | hoje só os cinco, sem selo; com os temas prontos (simulado), ordem e selo "Fim de ano" |
| `src/components/create/CreateFlow.panels.test.tsx` | seletor real do editor: cinco estilos; trocar grava estilo, tema legado e efeito padrão; prévia acompanha |
| `src/lib/publicPreview.test.ts` | efeito reservado nunca vaza para estilo publicado; tema registrado mantém o id |
| `src/server/presentationReady.test.ts` | criação e autosave recusam estilo não pronto (inclusive no patch completo), aceitam os prontos, reenvio do mesmo estilo, efeito reservado recusado, token antes de tudo |
| `src/server/presentationReady.integration.test.ts` | o mesmo contra o PostgreSQL (`RUN_DB_TESTS=true`, `pnpm test:integration:pg17`) |

**Fixtures:** se uma mudança intencional num estilo publicado for aprovada, regenere a fixture no
mesmo commit e diga no PR. Mudança grande num estilo publicado = id novo (regra do registro).

## 7. Como liberar um tema

No PR do tema (um por tema):

1. Desenhar a composição em `Scene.tsx` (peças em `decor`), o CSS em `presentation.css` sob
   `[data-style="<id>"]`, o enfeite via `dressing` (se houver) e as cores/efeitos em
   `EffectsLayer.tsx` (implementar e acrescentar a `RENDERED_EFFECTS` os efeitos do tema).
2. Passar `dressing` onde o envelope é montado: `/c/[slug]/page.tsx`, `OpeningPreview` em
   `CreateFlow.tsx` e `PublicGiftView` (se o enfeite aparecer aberto).
3. Rever paleta, `effects.default`, `opening.ms` e os tokens `shade`/`labelInk`.
4. Trocar `ready: false` por `ready: true` **no último commit** do PR.
5. Atualizar os testes que fixam "só os cinco" (`presets.test.ts`, `StylePicker.test.tsx`,
   `CreateFlow.panels.test.tsx`, `presentationReady*.test.ts`) e acrescentar a fixture do tema.
6. Validar: lint, typecheck, suíte, PG17, build, capturas mobile/desktop, aparelho real,
   movimento reduzido, `/presente/` e a prévia do link.

Os testes impedem liberar um tema sem cena, sem cores de efeito ou oferecendo efeito sem desenho.
Não há regra de calendário: os temas ficam disponíveis o ano todo; a ordem do seletor é a de
`PICKER_ORDER`, mudada por commit quando se quiser.

## 8. Natal — "Laço de Presente" (liberado)

Estado: **`ready: true`** depois da aprovação visual. Aparece no seletor logo depois de Papel e
Luz, com o selo "Fim de ano"; o servidor aceita `natal-laco` e seus efeitos (estrelas, neve,
brilho, sem efeito). O Ano-Novo continua `ready: false` e recusado, inclusive em requisições
diretas à API (`presentationReady.routes.test.ts`). O desenho aprovado está travado em
`__fixtures__/style-natal-laco.html` e `__fixtures__/natal-laco-preset.json`.

| Parte | Onde |
| --- | --- |
| Cena (fim de tarde quente, linho cru, pinho, laranja seca, canela, bolinhas douradas, estrelas de papel penduradas; fita desfeita na mesa só com a carta aberta) | `Scene.tsx` (`NatalLaco`), peças em `seasonal/natalDecor.tsx`, CSS em `presentation.css` ("Natal — Laço de Presente") |
| Embrulho do envelope (fita de cetim em cruz, laço com o lacre dourado no nó, pontas em "V", etiqueta com o nome) | `seasonal/GiftWrap.tsx`, entra pelo `dressing` |
| Ponto único de montagem do envelope | `seasonal/envelopeDressing.tsx` (`envelopeFront`): `/c/[slug]` e `OpeningPreview`. Para os cinco estilos devolve só `{ label }` (HTML idêntico) |
| Abertura (2500 ms): laço reage → alças recolhem → pontas e etiqueta caem → fita sai pelas bordas → aba abre → carta sobe | CSS (`ps-xm-*`), `opening: { ms: 2500, effectsAt: 1500 }` |
| "Estrelas de papel" (9, padrão), "Neve de papel" (10), "Brilho", "Sem efeito" | `EffectsLayer.tsx` |
| Efeito começando durante a abertura | `opening.effectsAt` + `EffectsLayer delayMs` (opcional; estilos publicados sem mudança) |
| Folha aberta (filete dourado, detalhe romã, ornamento com fios) | CSS sob `.ps[data-style="natal-laco"]` |
| Miniatura do seletor (papel kraft com fita e laço) | CSS sob `.ps-thumb[data-style="natal-laco"]` |
| `/presente/` | envelope aberto sem embrulho; a fita aparece desfeita sobre a mesa |

Sem movimento (preferência do sistema): o envelope embrulhado fica parado e o toque abre a
carta direto. Aparelho modesto (`data-lowfx`): sem partículas; a abertura continua.

Testes: `seasonal/natalTheme.test.tsx` (cena, embrulho, coreografia, tempo, efeitos, música,
fotos, prévias, movimento reduzido, acessibilidade, preservação) e
`seasonal/natalPicker.test.tsx` (miniatura no seletor).
