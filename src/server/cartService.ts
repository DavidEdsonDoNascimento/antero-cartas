import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";

/** Cliente Prisma ou cliente de transação — mesma API para os dois. */
type Db = typeof prisma | Prisma.TransactionClient;
import { generateEditToken, hashEditToken, verifyEditToken } from "@/lib/editToken";
import { generateSlug } from "@/lib/slug";
import { computeExpiresAt, isExpired } from "@/lib/expiry";
import { type DbCartRow } from "@/lib/cartMapping";
import { toDomainCart } from "@/server/cartDto";
import { MAX_CART_PHOTOS, MAX_UPLOAD_BYTES } from "@/lib/limits";
import { ALLOWED_IMAGE_MIME, extensionForMime, sniffImageMime } from "@/lib/imageMagic";
import { getStorage } from "@/server/storage";
import { ApiError } from "@/server/errors";
import type { DraftUpdateInput } from "@/server/schemas";
import { clampFraming, type PhotoFraming } from "@/lib/photoFraming";
import type { Cart, PlanType } from "@/lib/types";
import { getPreset, isPresentationId, isSelectablePresentation } from "@/content/presentation/presets";

const EDITABLE_STATUSES = new Set(["DRAFT", "AWAITING_PAYMENT"]);
const cartInclude = { media: { orderBy: { position: "asc" as const } } };

// --- Leitura / autorização -------------------------------------------------

async function loadRow(cartId: string): Promise<DbCartRow> {
  const row = await prisma.cart.findUnique({ where: { id: cartId }, include: cartInclude });
  if (!row) throw new ApiError("not_found", "Rascunho não encontrado.");
  return row as unknown as DbCartRow;
}

async function loadRowWithToken(
  cartId: string,
  token: string | null,
): Promise<DbCartRow & { editTokenHash: string }> {
  if (!token) throw new ApiError("unauthorized", "Token de edição ausente.");
  const row = await prisma.cart.findUnique({ where: { id: cartId }, include: cartInclude });
  if (!row) throw new ApiError("not_found", "Rascunho não encontrado.");
  if (!verifyEditToken(token, row.editTokenHash)) {
    throw new ApiError("unauthorized", "Token de edição inválido.");
  }
  return row as unknown as DbCartRow & { editTokenHash: string };
}

function requireEditable(status: string): void {
  if (!EDITABLE_STATUSES.has(status)) {
    throw new ApiError("forbidden_state", "Esta carta não pode mais ser editada.");
  }
}

// --- Criação / atualização do rascunho -------------------------------------

export async function createDraft(
  initial?: DraftUpdateInput,
): Promise<{ cart: Cart; editToken: string }> {
  assertPresentationSelectable(null, initial ?? {});
  const editToken = generateEditToken();
  const data = { editTokenHash: hashEditToken(editToken), ...buildUpdateData(initial ?? {}) };
  const row = await prisma.cart.create({ data, include: cartInclude });
  return { cart: toDomainCart(row as unknown as DbCartRow), editToken };
}

export async function getCartForEdit(cartId: string, token: string | null): Promise<Cart> {
  const row = await loadRowWithToken(cartId, token);
  return toDomainCart(row);
}

export async function updateDraft(
  cartId: string,
  token: string | null,
  input: DraftUpdateInput,
): Promise<Cart> {
  const row = await loadRowWithToken(cartId, token);
  requireEditable(row.status);
  assertPresentationSelectable(row, input);
  assertEffectAllowed(row, input);

  // Com uma cobrança aberta (AWAITING_PAYMENT) a carta continua editável, mas
  // não pode deixar de ser publicável: a publicação roda dentro da confirmação
  // do pagamento e, se a carta estiver incompleta, um pagamento aprovado fica
  // sem carta (risco registrado na entrega 1.1). Uma alteração que a deixaria
  // incompleta só é gravada em DRAFT — e a condição vai na própria escrita, para
  // não haver janela entre a leitura e a criação do pedido.
  const statuses = keepsPublishable(row, input) ? EDITABLE : DRAFT_ONLY;

  // Com a versão informada, a escrita é condicional na própria consulta: um
  // envio atrasado, baseado numa versão que já passou, não sobrescreve um texto
  // mais novo. Sem ela (aba aberta numa versão anterior do site), vale o de sempre.
  if (input.clientUpdatedAt) {
    const base = new Date(input.clientUpdatedAt);
    const version = new Date(Math.max(Date.now(), base.getTime() + 1));
    const { count } = await prisma.cart.updateMany({
      where: {
        id: cartId,
        updatedAt: base,
        status: { in: [...statuses] },
      },
      // A versão sempre anda: com o relógio da instância igual ou atrás da base
      // (mesmo milissegundo, relógios divergentes), ela se repetiria e um envio
      // atrasado passaria pela comparação acima.
      data: { ...buildUpdateData(input), updatedAt: version },
    });
    if (count === 0) {
      await explainRefusedWrite(cartId, input);
      throw new ApiError("conflict", "A cartinha mudou desde o último salvamento.");
    }
    // A versão desta escrita, não a da releitura: se outra instância gravou nesse
    // meio-tempo, o próximo envio desta aba precisa receber o 409 e ficar sabendo.
    return { ...toDomainCart(await loadRow(cartId)), updatedAt: version.toISOString() };
  }

  const { count } = await prisma.cart.updateMany({
    where: { id: cartId, status: { in: [...statuses] } },
    data: buildUpdateData(input),
  });
  if (count === 0) {
    await explainRefusedWrite(cartId, input);
    throw new ApiError("conflict", "A cartinha mudou desde o último salvamento.");
  }
  return toDomainCart(await loadRow(cartId));
}

const EDITABLE = ["DRAFT", "AWAITING_PAYMENT"] as const;
const DRAFT_ONLY = ["DRAFT"] as const;

/** Mesmos requisitos de conteúdo de `assertPublishable`, sobre a carta depois do patch. */
function keepsPublishable(row: DbCartRow, input: DraftUpdateInput): boolean {
  const title = input.title ?? row.title;
  const message = input.message ?? row.message;
  const recipientType = "recipientType" in input ? input.recipientType : row.recipientType;
  return Boolean(title.trim() && message.trim() && recipientType);
}

/** Por que a escrita condicional não pegou nenhuma linha: estado, pagamento ou versão. */
async function explainRefusedWrite(cartId: string, input: DraftUpdateInput): Promise<void> {
  const current = await loadRow(cartId);
  requireEditable(current.status);
  if (current.status === "AWAITING_PAYMENT" && !keepsPublishable(current, input)) {
    throw new ApiError(
      "pending_payment_incomplete",
      "Com o pagamento em andamento, a cartinha precisa continuar com a mensagem. Escreva algo antes de sair.",
    );
  }
}

/**
 * Só um estilo PRONTO pode ser escolhido. O Zod aceita qualquer id registrado
 * (inclusive os de `ready: false`, que existem para leitura e rollback); esta
 * regra fecha a escolha no servidor, sem depender do editor.
 *
 * Reenviar o estilo que a carta JÁ TEM não é escolher: o autosave manda o patch
 * inteiro a cada gravação, e um rascunho cujo estilo deixasse de estar pronto
 * não pode parar de salvar o texto por isso.
 */
function assertPresentationSelectable(row: DbCartRow | null, input: DraftUpdateInput): void {
  const next = input.presentation;
  if (next === undefined || next === row?.presentation) return;
  if (!isSelectablePresentation(next)) {
    throw new ApiError("invalid", "Este estilo ainda não está disponível.");
  }
}

/** O efeito escolhido precisa ser permitido pelo estilo que a carta terá depois do patch. */
function assertEffectAllowed(row: DbCartRow, input: DraftUpdateInput): void {
  const effect = input.presentationOptions?.effect;
  if (!effect || effect === "none") return;
  const presentation = input.presentation ?? row.presentation ?? null;
  if (!presentation || !isPresentationId(presentation)) {
    throw new ApiError("invalid", "Escolha um estilo antes de escolher o efeito.");
  }
  if (!getPreset(presentation).effects.allowed.includes(effect)) {
    throw new ApiError("invalid", "Este efeito não está disponível para o estilo escolhido.");
  }
}

/** Monta o objeto de atualização apenas com as chaves realmente enviadas. */
function buildUpdateData(input: DraftUpdateInput): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  const simple = [
    "recipientType",
    "recipientName",
    "occasion",
    "title",
    "message",
    "senderName",
    "signature",
    "theme",
    "showRelationshipCounter",
    "planType",
    "presentation",
    "sharePreviewVersion",
  ] as const;
  for (const key of simple) {
    if (key in input) data[key] = input[key];
  }
  if ("presentationOptions" in input) {
    // JSON nulo do Prisma: `null` limpa as opções e o estilo volta ao efeito padrão.
    data.presentationOptions = input.presentationOptions ?? Prisma.DbNull;
  }
  if ("relationshipStartDate" in input) {
    data.relationshipStartDate = input.relationshipStartDate
      ? new Date(input.relationshipStartDate)
      : null;
  }
  if ("music" in input) {
    const m = input.music;
    if (!m) {
      Object.assign(data, {
        musicVideoId: null,
        musicUrl: null,
        musicTitle: null,
        musicChannelTitle: null,
        musicThumbnailUrl: null,
        musicSource: null,
      });
    } else {
      Object.assign(data, {
        musicVideoId: m.videoId,
        musicUrl: m.youtubeUrl,
        musicTitle: m.title ?? null,
        musicChannelTitle: m.channelTitle ?? null,
        musicThumbnailUrl: m.thumbnailUrl ?? null,
        musicSource: m.source === "search" ? "SEARCH" : "MANUAL",
      });
    }
  }
  return data;
}

// --- Mídia -----------------------------------------------------------------

/** `uploadId` vem do cliente: só UUID, para nunca virar outra coisa na chave. */
const UPLOAD_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * `uploadId` (opcional) torna o envio idempotente. Ele entra na chave como
 * prefixo — `carts/{cartId}/{uploadId}_{uuid do servidor}.{ext}` —, então um
 * reenvio da mesma foto (resposta perdida numa rede móvel, prazo esgotado no
 * cliente) encontra a foto já gravada e devolve a carta sem duplicá-la. A
 * parte imprevisível da URL continua sendo gerada aqui, e o formato segue
 * casando com STORAGE_KEY_RE. Sem coluna nova: nada muda no banco.
 */
export async function addMedia(
  cartId: string,
  token: string | null,
  file: { body: Buffer; declaredType: string; width?: number; height?: number; uploadId?: string },
): Promise<Cart> {
  const row = await loadRowWithToken(cartId, token);
  requireEditable(row.status);

  const uploadId = file.uploadId?.toLowerCase();
  if (uploadId !== undefined && !UPLOAD_ID_RE.test(uploadId)) {
    throw new ApiError("invalid", "Identificador de envio inválido.");
  }
  if (uploadId) {
    const existing = await prisma.cartMedia.findFirst({
      where: { cartId, storageKey: { startsWith: `carts/${cartId}/${uploadId}_` } },
      select: { id: true },
    });
    if (existing) return toDomainCart(await loadRow(cartId));
  }

  if (file.body.byteLength > MAX_UPLOAD_BYTES) {
    throw new ApiError("invalid", "Imagem muito grande.");
  }
  const realMime = sniffImageMime(file.body);
  if (!realMime || !ALLOWED_IMAGE_MIME.has(realMime)) {
    throw new ApiError("invalid", "Arquivo não é uma imagem válida (JPG, PNG ou WEBP).");
  }

  const count = await prisma.cartMedia.count({ where: { cartId } });
  if (count >= MAX_CART_PHOTOS) {
    throw new ApiError("limit_reached", `Máximo de ${MAX_CART_PHOTOS} fotos.`);
  }

  const name = uploadId ? `${uploadId}_${randomUUID()}` : randomUUID();
  const key = `carts/${cartId}/${name}.${extensionForMime(realMime)}`;
  const { url } = await getStorage().put({ key, body: file.body, contentType: realMime });

  await prisma.cartMedia.create({
    data: {
      cartId,
      type: "photo",
      url,
      storageKey: key,
      mimeType: realMime,
      sizeBytes: file.body.byteLength,
      width: clampDim(file.width),
      height: clampDim(file.height),
      position: count,
    },
  });

  return toDomainCart(await loadRow(cartId));
}

function clampDim(n: number | undefined): number | null {
  return typeof n === "number" && n > 0 && n <= 10000 ? Math.round(n) : null;
}

export async function removeMedia(
  cartId: string,
  token: string | null,
  mediaId: string,
): Promise<Cart> {
  const row = await loadRowWithToken(cartId, token);
  requireEditable(row.status);

  const media = await prisma.cartMedia.findFirst({ where: { id: mediaId, cartId } });
  if (!media) throw new ApiError("not_found", "Foto não encontrada.");

  // Remove no banco (e renumera) e depois no storage (best-effort).
  await prisma.$transaction(async (tx) => {
    await tx.cartMedia.delete({ where: { id: mediaId } });
    const rest = await tx.cartMedia.findMany({
      where: { cartId },
      orderBy: { position: "asc" },
    });
    await Promise.all(
      rest.map((m, i) =>
        m.position === i
          ? Promise.resolve()
          : tx.cartMedia.update({ where: { id: m.id }, data: { position: i } }),
      ),
    );
  });
  // Best-effort de verdade: o banco já é a fonte da verdade e a foto saiu da
  // carta. Com storage remoto uma falha de rede aqui deixaria o usuário com
  // erro 500 numa remoção que, do ponto de vista dele, já aconteceu. No pior
  // caso sobra um objeto órfão no bucket.
  try {
    await getStorage().delete(media.storageKey);
  } catch (err) {
    console.error(`[storage] falha ao remover ${media.storageKey}:`, err);
  }

  return toDomainCart(await loadRow(cartId));
}

/**
 * Grava (ou limpa, com `null`) o enquadramento de UMA foto.
 *
 * Autorização: exatamente a mesma do resto da edição do rascunho — token de
 * edição válido (`loadRowWithToken`) e carta ainda editável. Além disso a
 * foto é buscada com `cartId` no filtro, então o id de uma foto de OUTRO
 * rascunho não é encontrado e vira 404: um token válido não dá acesso às
 * fotos de outra carta.
 *
 * Só metadados mudam aqui. O arquivo no storage nunca é reescrito, e o
 * enquadramento fica preso ao id da foto — reordenar ou trocar a capa
 * (`reorderMedia`, que só escreve `position`) não o afeta.
 */
export async function updateMediaFraming(
  cartId: string,
  token: string | null,
  mediaId: string,
  framing: PhotoFraming | null,
): Promise<Cart> {
  const row = await loadRowWithToken(cartId, token);
  requireEditable(row.status);

  const media = await prisma.cartMedia.findFirst({
    where: { id: mediaId, cartId },
    select: { id: true },
  });
  if (!media) throw new ApiError("not_found", "Foto não encontrada.");

  // Reaplica o clamp do domínio mesmo depois do Zod: é o schema que recusa o
  // que está fora de faixa, e é aqui que o valor gravado fica canônico
  // (arredondado), sem depender de quem chamou.
  const value = framing ? clampFraming(framing) : null;
  await prisma.cartMedia.update({
    where: { id: mediaId },
    data: {
      focalX: value?.x ?? null,
      focalY: value?.y ?? null,
      zoom: value?.zoom ?? null,
    },
  });

  return toDomainCart(await loadRow(cartId));
}

export async function reorderMedia(
  cartId: string,
  token: string | null,
  order: string[],
): Promise<Cart> {
  const row = await loadRowWithToken(cartId, token);
  requireEditable(row.status);

  const existing = new Set(row.media.map((m) => m.id));
  if (order.length !== existing.size || !order.every((id) => existing.has(id))) {
    throw new ApiError("invalid", "Ordem de fotos inválida.");
  }

  await prisma.$transaction(
    order.map((id, i) =>
      prisma.cartMedia.update({ where: { id }, data: { position: i } }),
    ),
  );
  return toDomainCart(await loadRow(cartId));
}

// --- Publicação ------------------------------------------------------------

/**
 * Requisitos mínimos para publicar. Lança conflito se incompleta.
 *
 * O remetente (`senderName`) é opcional. Esta regra roda dentro da transação
 * de confirmação do pagamento: voltar a exigi-lo com pedidos PENDING de
 * cartas sem remetente faria um pagamento aprovado falhar ao publicar.
 */
export function assertPublishable(row: DbCartRow): void {
  const ok =
    row.title.trim() &&
    row.message.trim() &&
    row.recipientType &&
    row.planType;
  if (!ok) throw new ApiError("conflict", "Cartinha incompleta para publicação.");
}

async function uniqueSlug(db: Db): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const slug = generateSlug(); // >=128 bits de entropia (ver lib/slug.ts)
    const exists = await db.cart.findUnique({ where: { slug }, select: { id: true } });
    if (!exists) return slug;
  }
  throw new ApiError("server", "Não foi possível gerar um link único.");
}

/**
 * Identificador da prévia pública. Mesmo gerador do slug (CSPRNG, ≈130 bits),
 * mas sorteio próprio: não deriva do slug nem do `id`, então conhecer a prévia
 * não leva à carta.
 */
async function uniquePublicId(db: Db): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const publicId = generateSlug();
    const exists = await db.cart.findUnique({ where: { publicId }, select: { id: true } });
    if (!exists) return publicId;
  }
  throw new ApiError("server", "Não foi possível gerar um link único.");
}

/**
 * Publica a carta (idempotente). Chamada dentro da transação de confirmação
 * de pagamento (orderService), recebendo `tx` para que pedido+publicação
 * sejam atômicos. Aceita também o client normal fora de transação.
 *
 * `planType` é o plano do **pedido efetivamente pago** (`Order.planType`),
 * nunca `Cart.planType` lido do banco: a Cart é editável em
 * `AWAITING_PAYMENT` (o comprador pode voltar e trocar de plano com uma
 * cobrança já aberta), então `Cart.planType` pode divergir do que foi
 * realmente cobrado no pedido que está sendo finalizado. O pedido pago é o
 * contrato — é dele que vem a duração, e a Cart é reconciliada com esse
 * valor na mesma escrita (auditoria de 2026-08-30: duração entregue não
 * seguia o plano pago).
 */
export async function publishCartWithClient(
  db: Db,
  cartId: string,
  paidAt: Date,
  planType: PlanType,
): Promise<DbCartRow> {
  const row = (await db.cart.findUnique({
    where: { id: cartId },
    include: cartInclude,
  })) as unknown as DbCartRow | null;
  if (!row) throw new ApiError("not_found", "Rascunho não encontrado.");

  if (row.status === "PUBLISHED" && row.slug) return row; // idempotente
  assertPublishable(row);

  const slug = row.slug ?? (await uniqueSlug(db));
  // Na mesma escrita do slug: toda carta publicada daqui em diante nasce com os
  // dois links. Publicação repetida cai no retorno idempotente acima e nunca
  // troca nenhum dos dois.
  const publicId = row.publicId ?? (await uniquePublicId(db));
  const expiresAt = computeExpiresAt(planType, paidAt);

  await db.cart.update({
    where: { id: cartId },
    data: { status: "PUBLISHED", slug, publicId, publishedAt: paidAt, expiresAt, planType },
  });
  return (await db.cart.findUnique({
    where: { id: cartId },
    include: cartInclude,
  })) as unknown as DbCartRow;
}

/** Publica fora de uma transação (uso avulso/testes). */
export async function publishCart(cartId: string, paidAt: Date, planType: PlanType): Promise<DbCartRow> {
  return publishCartWithClient(prisma, cartId, paidAt, planType);
}

// --- Rota pública ----------------------------------------------------------

export type PublicCartResult =
  | { state: "ok"; cart: Cart }
  | { state: "not_found" }
  | { state: "expired" };

/**
 * Decisão pura de `findReversedOrderStatus`, sobre os status dos pedidos da
 * carta: um `PAID` basta para manter o acesso; sem nenhum, vale a reversão
 * (contestação antes de estorno, só para ter um retorno determinístico).
 */
export function reversedStatusFrom(
  statuses: readonly string[],
): "REFUNDED" | "CHARGED_BACK" | null {
  if (statuses.includes("PAID")) return null;
  if (statuses.includes("CHARGED_BACK")) return "CHARGED_BACK";
  if (statuses.includes("REFUNDED")) return "REFUNDED";
  return null;
}

/**
 * Estornada (`REFUNDED`) ou contestada (`CHARGED_BACK`): o link continua
 * existindo, mas o acesso público precisa parar — sem isso, uma carta
 * estornada fica acessível para sempre (achado de auditoria, task 013
 * seção 9). O mesmo `"not_found"` de uma cartinha inexistente é devolvido
 * de propósito: o status financeiro do pedido nunca é público.
 *
 * `Order` é `Cart[]` (várias tentativas de pagamento podem existir para o
 * mesmo rascunho — retry após recusa, plano trocado, cobrança duplicada), e
 * por isso a regra não olha "o pedido mais recente": o acesso só é revogado
 * quando a carta tem pagamento revertido e **nenhum** pedido `PAID` restante
 * (task 014, seção 1). Estornar uma cobrança duplicada, em qualquer ordem
 * cronológica, não tira do ar uma carta que ainda tem um pagamento válido.
 * Tentativas `PENDING`/`FAILED`/`EXPIRED`/`CANCELLED` não contam nem a favor
 * nem contra: não são pagamento válido, mas também não são reversão.
 *
 * Não depende de ordenação (`paidAt`, `updatedAt`): o `ORDER BY paidAt DESC`
 * anterior punha pedidos com `paidAt` nulo (ex.: `PENDING` → `REFUNDED`) em
 * primeiro no Postgres.
 *
 * Cartas de demonstração/seed publicadas diretamente no banco
 * (`prisma/seed.ts`, ex. `seed-expirada`) não têm Order nenhuma — a busca
 * abaixo não encontra nada e o acesso é preservado, de propósito: não há
 * pagamento nenhum para revogar.
 */
export async function findReversedOrderStatus(cartId: string): Promise<"REFUNDED" | "CHARGED_BACK" | null> {
  const orders = await prisma.order.findMany({
    where: { cartId, status: { in: ["PAID", "REFUNDED", "CHARGED_BACK"] } },
    select: { status: true },
  });
  return reversedStatusFrom(orders.map((o) => o.status));
}

export async function getPublicCart(slug: string): Promise<PublicCartResult> {
  const row = await prisma.cart.findUnique({ where: { slug }, include: cartInclude });
  if (!row || row.status !== "PUBLISHED") return { state: "not_found" };
  if (isExpired(row.expiresAt)) return { state: "expired" };
  if (await findReversedOrderStatus(row.id)) return { state: "not_found" };
  return { state: "ok", cart: toDomainCart(row as unknown as DbCartRow) };
}
