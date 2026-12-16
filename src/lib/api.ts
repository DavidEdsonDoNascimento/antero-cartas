/**
 * Cliente HTTP tipado para o backend (Fase 2). Roda no navegador.
 * Não importa nada de `@/server/*` (evita puxar Prisma/Node para o bundle
 * do cliente) — os tipos de resposta são espelhados aqui estruturalmente.
 */

import type { Cart } from "@/lib/types";
import type { PhotoFraming } from "@/lib/photoFraming";
import { extensionForMime } from "@/lib/imageMagic";
import type { PublicPlanPrices } from "@/lib/planPrice";

const EDIT_TOKEN_HEADER = "x-cart-edit-token";

export class ApiClientError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
  }
}

/** Requisição abortada por `timeoutMs` — distinta de uma falha de rede comum. */
export class RequestTimeoutError extends Error {
  constructor() {
    super("Tempo esgotado ao consultar o servidor.");
    this.name = "RequestTimeoutError";
  }
}

async function request<T>(
  path: string,
  init: RequestInit & { token?: string | null; timeoutMs?: number } = {},
): Promise<T> {
  const { token, headers, timeoutMs, ...rest } = init;
  const controller = timeoutMs ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res: Response;
  // O prazo cobre também a leitura do corpo: numa rede móvel a resposta pode
  // parar no meio, e `res.json()` sem prazo ficaria pendurado para sempre.
  let data: { error?: { code?: string; message?: string } } | null;
  try {
    res = await fetch(path, {
      ...rest,
      signal: controller?.signal,
      headers: {
        ...(headers ?? {}),
        ...(token ? { [EDIT_TOKEN_HEADER]: token } : {}),
      },
    });
    data = await res.json().catch(() => null);
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw new RequestTimeoutError();
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (controller?.signal.aborted) throw new RequestTimeoutError();
  if (!res.ok) {
    const code = data?.error?.code ?? "unknown";
    const message = data?.error?.message ?? "Erro inesperado. Tente novamente.";
    throw new ApiClientError(code, message, res.status);
  }
  if (data === null) {
    throw new ApiClientError("invalid_response", "Resposta inválida do servidor.", res.status);
  }
  return data as T;
}

// --- Rascunho ----------------------------------------------------------------

export type CartPatch = Partial<{
  recipientType: Cart["recipientType"];
  recipientName: string;
  occasion: string | null;
  title: string;
  message: string;
  senderName: string;
  signature: string;
  theme: Cart["theme"];
  music: Cart["music"];
  relationshipStartDate: string | null;
  showRelationshipCounter: boolean;
  planType: Cart["planType"];
  presentation: Cart["presentation"];
  presentationOptions: Cart["presentationOptions"];
  sharePreviewVersion: 1;
}>;

export function createDraft(initial?: CartPatch): Promise<{ cart: Cart; editToken: string }> {
  return request("/api/carts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(initial ?? {}),
  });
}

export function fetchCart(
  cartId: string,
  token: string,
  options: { timeoutMs?: number } = {},
): Promise<{ cart: Cart }> {
  return request(`/api/carts/${cartId}`, { token, timeoutMs: options.timeoutMs });
}

/**
 * Prazo de um salvamento. Sem ele, uma conexão que trava deixaria o rascunho
 * "salvando" para sempre, com todos os salvamentos seguintes na fila.
 */
const SAVE_TIMEOUT_MS = 20_000;

/**
 * `clientUpdatedAt` é a versão em que este envio se baseia: se a carta mudou
 * desde então, o servidor responde 409 em vez de gravar (ver `updateDraft`).
 */
export function patchCart(
  cartId: string,
  token: string,
  patch: CartPatch,
  options: { clientUpdatedAt?: string; keepalive?: boolean } = {},
): Promise<{ cart: Cart }> {
  return request(`/api/carts/${cartId}`, {
    method: "PATCH",
    token,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...patch, clientUpdatedAt: options.clientUpdatedAt }),
    timeoutMs: SAVE_TIMEOUT_MS,
    keepalive: options.keepalive,
  });
}

// --- Fotos ---------------------------------------------------------------------

/**
 * Prazo do envio de uma foto. Sem ele, uma conexão móvel que trava no meio
 * deixava o upload eternamente em andamento. Folgado de propósito: o
 * fallback pode mandar o original (até 10 MB) por uma rede lenta.
 */
const UPLOAD_TIMEOUT_MS = 120_000;

/**
 * `uploadId` (UUID gerado no cliente, um por foto) torna o envio idempotente:
 * se a resposta se perder depois de o servidor gravar — conexão móvel que cai,
 * prazo esgotado — o "Tentar de novo" com o mesmo id devolve a foto já gravada
 * em vez de criar uma duplicata.
 */
export function uploadPhoto(
  cartId: string,
  token: string,
  blob: Blob,
  dims?: { width: number; height: number },
  uploadId?: string,
): Promise<{ cart: Cart }> {
  const form = new FormData();
  // O nome é só informativo: o servidor decide o tipo pelos magic bytes.
  form.append("file", blob, `photo.${extensionForMime(blob.type)}`);
  if (dims) {
    form.append("width", String(dims.width));
    form.append("height", String(dims.height));
  }
  if (uploadId) form.append("uploadId", uploadId);
  return request(`/api/carts/${cartId}/media`, {
    method: "POST",
    token,
    body: form,
    timeoutMs: UPLOAD_TIMEOUT_MS,
  });
}

export function removePhoto(
  cartId: string,
  token: string,
  mediaId: string,
): Promise<{ cart: Cart }> {
  return request(`/api/carts/${cartId}/media/${mediaId}`, { method: "DELETE", token });
}

/**
 * Salva o enquadramento (ponto focal + zoom) de uma foto. `null` restaura o
 * padrão. Não reenvia a imagem — só os metadados.
 */
export function updatePhotoFraming(
  cartId: string,
  token: string,
  mediaId: string,
  framing: PhotoFraming | null,
): Promise<{ cart: Cart }> {
  return request(`/api/carts/${cartId}/media/${mediaId}`, {
    method: "PATCH",
    token,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ framing }),
  });
}

export function reorderPhotos(
  cartId: string,
  token: string,
  order: string[],
): Promise<{ cart: Cart }> {
  return request(`/api/carts/${cartId}/media/reorder`, {
    method: "POST",
    token,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ order }),
  });
}

// --- Preços dos planos -----------------------------------------------------------

/** Preço vigente dos planos, sempre do servidor e sem cache (docs/0013). */
export function fetchPlanPrices(): Promise<{ plans: PublicPlanPrices }> {
  return request("/api/plans", { cache: "no-store", timeoutMs: 10_000 });
}

// --- Pedido / pagamento mock ----------------------------------------------------

export interface OrderSummary {
  id: string;
  cartId: string;
  status: "PENDING" | "PAID" | "FAILED" | "REFUNDED" | "EXPIRED" | "CANCELLED" | "CHARGED_BACK";
  planType: "LIMITED" | "PERMANENT";
  amount: number;
  currency: string;
  paidAt: string | null;
  createdAt: string;
}

export interface OrderResult {
  order: OrderSummary;
  cart: Cart | null;
  publicUrl: string | null;
  qrCodeDataUrl: string | null;
}

export interface CreateOrderInput {
  cartId: string;
  planType: Cart["planType"];
  /** Valor que a tela mostrou (centavos). Só detecta tela desatualizada (409 `price_changed`). */
  expectedAmountCents?: number;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  acceptTerms: true;
}

export function createOrder(
  token: string,
  input: CreateOrderInput,
): Promise<{ order: OrderSummary }> {
  return request("/api/orders", {
    method: "POST",
    token,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

/** Timeout curto: esta chamada é repetida via polling, não deve travar a UI. */
const ORDER_POLL_TIMEOUT_MS = 8000;

export function getOrderResult(orderId: string): Promise<OrderResult> {
  return request(`/api/orders/${orderId}`, { timeoutMs: ORDER_POLL_TIMEOUT_MS });
}

export function mockConfirm(
  orderId: string,
  action: "success" | "fail" | "expire" = "success",
): Promise<OrderResult> {
  return request(`/api/orders/${orderId}/mock-confirm`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action }),
  });
}

// --- Pagamento real (Mercado Pago) — task 013 -------------------------------

export interface PixPaymentData {
  qrCode: string;
  qrCodeBase64: string;
  expiresAt: string | null;
}

export function createPixPayment(
  orderId: string,
  token: string,
): Promise<{ order: OrderSummary; pix: PixPaymentData }> {
  return request(`/api/orders/${orderId}/payments/pix`, {
    method: "POST",
    token,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
}

export interface CardPaymentInput {
  token: string;
  installments: number;
  paymentMethodId: string;
  issuerId?: string;
  /** Valor mostrado no formulário do cartão (centavos); nunca define a cobrança. */
  expectedAmountCents?: number;
}

export function createCardPayment(
  orderId: string,
  token: string,
  card: CardPaymentInput,
): Promise<{ order: OrderSummary; status: "pending" | "paid" | "failed" | "expired"; statusDetail?: string }> {
  return request(`/api/orders/${orderId}/payments/card`, {
    method: "POST",
    token,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(card),
  });
}
