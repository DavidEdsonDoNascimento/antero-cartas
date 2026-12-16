import { prisma } from "@/lib/db";
import type { DbCartRow } from "@/lib/cartMapping";
import { buildPublicCartUrl, buildPublicGiftUrl } from "@/lib/publicUrl";
import type { Cart } from "@/lib/types";
import { toDomainCart } from "@/server/cartDto";
import {
  cartSituation,
  publicAccess,
  summarizePayment,
  type CartSituation,
  type PaymentSummary,
  type PublicAccess,
} from "@/server/admin/carts/status";

/**
 * Detalhes de UMA cartinha para o painel (etapa 4, docs/0014). Só leitura.
 *
 * O que NUNCA sai daqui: `editTokenHash` (omitido na própria consulta), CPF e
 * telefone do comprador, QR Code/copia-e-cola do Pix, chaves de idempotência,
 * impressão do token do cartão, corpo dos e-mails e a chave de storage das
 * fotos. O resto é o necessário para atender o cliente.
 *
 * Quem chama é a página `/admin/cartinhas/[id]`, que já passou por
 * `requireAdminPage()` (garantido por `adminWiring.test.ts`).
 */

/** ids do sistema (cuid) — qualquer outra coisa nem chega ao banco. */
const CART_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export interface AdminCartOrder {
  id: string;
  status: string;
  planType: string;
  amountCents: number;
  currency: string;
  paymentMethod: string;
  provider: string;
  /** Id do pagamento no Mercado Pago (referência para suporte). */
  providerPaymentId: string | null;
  customerName: string;
  customerEmail: string;
  createdAt: Date;
  updatedAt: Date;
  paidAt: Date | null;
  pixExpiresAt: Date | null;
  /** Versão de preço que definiu o valor; `null` = preço da configuração ou pedido antigo. */
  planPriceVersion: number | null;
  paymentEvents: { id: string; type: string; rawStatus: string | null; createdAt: Date; processedAt: Date | null }[];
  emails: { type: string; status: string; attempts: number; createdAt: Date; sentAt: Date | null }[];
}

export interface AdminCartMedia {
  id: string;
  url: string;
  position: number;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  framing: { x: number; y: number; zoom: number } | null;
  createdAt: Date;
}

export interface AdminAuditRow {
  id: string;
  action: string;
  createdAt: Date;
  targetType: string | null;
  /** Final do id da sessão (nunca o id inteiro nem o token). */
  sessionRef: string | null;
  metadata: Record<string, unknown> | null;
}

export interface AdminCartDetail {
  id: string;
  slug: string | null;
  publicId: string | null;
  status: string;
  situation: CartSituation;
  publicAccess: PublicAccess;
  publicUrl: string | null;
  giftUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
  expiresAt: Date | null;
  planType: string | null;
  sharePreviewVersion: number | null;
  /** Conteúdo e apresentação, já no formato de domínio (o mesmo da rota pública). */
  cart: Cart;
  media: AdminCartMedia[];
  orders: AdminCartOrder[];
  payment: PaymentSummary;
  audit: AdminAuditRow[];
}

export async function loadAdminCartDetail(id: string, now: Date = new Date()): Promise<AdminCartDetail | null> {
  if (!CART_ID_RE.test(id)) return null;

  const row = await prisma.cart.findUnique({
    where: { id },
    omit: { editTokenHash: true },
    include: {
      media: { orderBy: { position: "asc" } },
      orders: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          status: true,
          planType: true,
          amount: true,
          currency: true,
          paymentMethod: true,
          provider: true,
          providerPaymentId: true,
          customerName: true,
          customerEmail: true,
          createdAt: true,
          updatedAt: true,
          paidAt: true,
          pixExpiresAt: true,
          planPrice: { select: { version: true } },
          paymentEvents: {
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { id: true, type: true, rawStatus: true, createdAt: true, processedAt: true },
          },
          emailDeliveries: {
            orderBy: { createdAt: "asc" },
            select: { type: true, status: true, attempts: true, createdAt: true, sentAt: true },
          },
        },
      },
    },
  });
  if (!row) return null;

  const orderIds = row.orders.map((o) => o.id);
  const auditRows = await prisma.adminAuditLog.findMany({
    where: {
      OR: [
        { targetType: "cart", targetId: row.id },
        ...(orderIds.length ? [{ targetType: "order", targetId: { in: orderIds } }] : []),
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
    select: { id: true, action: true, createdAt: true, targetType: true, sessionId: true, metadata: true },
  });

  const domain = toDomainCart(row as unknown as DbCartRow);
  // A chave de storage não serve para nada na tela (a URL já está em `url`).
  const cart: Cart = { ...domain, media: domain.media.map((m) => ({ ...m, storageKey: null })) };
  const situation = cartSituation(row, row.orders, now);

  return {
    id: row.id,
    slug: row.slug,
    publicId: row.publicId,
    status: row.status,
    situation,
    publicAccess: publicAccess(situation, row.slug),
    publicUrl: row.slug ? buildPublicCartUrl(row.slug) : null,
    giftUrl: row.publicId ? buildPublicGiftUrl(row.publicId) : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    publishedAt: row.publishedAt,
    expiresAt: row.expiresAt,
    planType: row.planType,
    sharePreviewVersion: row.sharePreviewVersion,
    cart,
    media: row.media.map((m) => {
      const domain = cart.media.find((d) => d.id === m.id);
      return {
        id: m.id,
        url: domain?.url ?? m.url,
        position: m.position,
        mimeType: m.mimeType,
        sizeBytes: m.sizeBytes,
        width: m.width,
        height: m.height,
        framing: domain?.framing ?? null,
        createdAt: m.createdAt,
      };
    }),
    orders: row.orders.map((o) => ({
      id: o.id,
      status: o.status,
      planType: o.planType,
      amountCents: o.amount,
      currency: o.currency,
      paymentMethod: o.paymentMethod,
      provider: o.provider,
      providerPaymentId: o.providerPaymentId,
      customerName: o.customerName,
      customerEmail: o.customerEmail,
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
      paidAt: o.paidAt,
      pixExpiresAt: o.pixExpiresAt,
      planPriceVersion: o.planPrice?.version ?? null,
      paymentEvents: o.paymentEvents,
      emails: o.emailDeliveries,
    })),
    payment: summarizePayment(row.orders),
    audit: auditRows.map((a) => ({
      id: a.id,
      action: a.action,
      createdAt: a.createdAt,
      targetType: a.targetType,
      sessionRef: a.sessionId ? a.sessionId.slice(-6) : null,
      metadata: a.metadata && typeof a.metadata === "object" && !Array.isArray(a.metadata)
        ? (a.metadata as Record<string, unknown>)
        : null,
    })),
  };
}

/**
 * Só o conteúdo que a folha da carta desenha, para a prévia do painel: sem id,
 * slug, publicId, status, plano ou chave de storage. É o que vai para o
 * componente do navegador.
 */
export function previewCartFrom(cart: Cart): Cart {
  return {
    ...cart,
    id: "",
    slug: null,
    publicId: null,
    status: "DRAFT",
    planType: null,
    expiresAt: null,
    publishedAt: null,
    media: cart.media.map((m) => ({ ...m, cartId: "", storageKey: null })),
  };
}
