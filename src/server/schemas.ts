import { z } from "zod";
import { LIMITS } from "@/lib/limits";
import { MAX_ZOOM, MIN_ZOOM } from "@/lib/photoFraming";
import { EFFECT_IDS, PRESENTATION_IDS } from "@/content/presentation/presets";

/** Validação central do servidor. Não confiar apenas no cliente. */

export const recipientTypeEnum = z.enum([
  "namorada",
  "namorado",
  "esposa",
  "marido",
  "mae",
  "pai",
  "amigo",
  "filho",
  "outro",
]);

export const themeEnum = z.enum(["romantico", "elegante", "delicado", "celebracao"]);
export const planEnum = z.enum(["LIMITED", "PERMANENT"]);
export const presentationEnum = z.enum(PRESENTATION_IDS);

/**
 * Opções do estilo, versionadas. `.strict()`: nada além de `v` e `effect`. A
 * checagem de que o efeito é permitido PELO ESTILO da carta fica no serviço
 * (`cartService.updateDraft`), porque depende do estilo já gravado.
 */
export const presentationOptionsSchema = z
  .object({ v: z.literal(1), effect: z.enum(EFFECT_IDS).optional() })
  .strict()
  .nullable();

export const musicSchema = z
  .object({
    videoId: z.string().regex(/^[a-zA-Z0-9_-]{11}$/),
    youtubeUrl: z.string().url().max(300),
    title: z.string().max(200).optional(),
    channelTitle: z.string().max(200).optional(),
    thumbnailUrl: z.string().url().max(500).optional(),
    source: z.enum(["search", "manual"]),
  })
  .nullable();

/** Atualização parcial do rascunho (autosave). Todos os campos opcionais. */
export const draftUpdateSchema = z
  .object({
    recipientType: recipientTypeEnum.nullable(),
    recipientName: z.string().max(LIMITS.recipientName),
    occasion: z.string().max(LIMITS.occasion).nullable(),
    title: z.string().max(LIMITS.title),
    message: z.string().max(LIMITS.message),
    senderName: z.string().max(LIMITS.senderName),
    signature: z.string().max(LIMITS.signature),
    theme: themeEnum,
    music: musicSchema,
    relationshipStartDate: z.string().datetime().nullable(),
    showRelationshipCounter: z.boolean(),
    planType: planEnum.nullable(),
    presentation: presentationEnum,
    presentationOptions: presentationOptionsSchema,
    /** Só pode ser marcada (1): quem criou viu o aviso da prévia pública. */
    sharePreviewVersion: z.literal(1),
    /** updatedAt conhecido pelo cliente, para proteção contra corrida. */
    clientUpdatedAt: z.string().datetime().optional(),
  })
  .partial()
  .strict();

export type DraftUpdateInput = z.infer<typeof draftUpdateSchema>;

/**
 * Enquadramento de UMA foto. Os limites são os mesmos do cliente
 * (`@/lib/photoFraming`), mas repetidos aqui porque o servidor não confia no
 * que chega: qualquer valor fora de 0..1 (ponto focal) ou de MIN_ZOOM..MAX_ZOOM
 * é recusado, e `.strict()` impede que campos extras — inclusive um "offset em
 * pixels" — entrem por engano. `null` limpa o ajuste (volta ao padrão).
 */
export const framingSchema = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    zoom: z.number().min(MIN_ZOOM).max(MAX_ZOOM),
  })
  .strict()
  .nullable();

export const mediaFramingSchema = z.object({ framing: framingSchema }).strict();

export type MediaFramingInput = z.infer<typeof mediaFramingSchema>;

/** Reordenação das fotos: lista completa de ids na nova ordem. */
export const reorderSchema = z.object({
  order: z.array(z.string().min(1)).min(1).max(24),
});

/**
 * Valor que a tela mostrou ao cliente, em centavos. Só serve para detectar
 * uma tela desatualizada (409 `price_changed`); NUNCA define o valor cobrado.
 * Opcional para não quebrar abas abertas antes do deploy.
 */
const expectedAmountCents = z.number().int().positive().max(10_000_000).optional();

/** Criação de pedido. O valor NÃO vem do cliente — é calculado no servidor. */
export const createOrderSchema = z.object({
  cartId: z.string().min(1),
  planType: planEnum,
  expectedAmountCents,
  customerName: z.string().trim().min(1).max(LIMITS.customerName),
  customerEmail: z.string().trim().email().max(LIMITS.customerEmail),
  customerPhone: z
    .string()
    .trim()
    .max(LIMITS.customerPhone)
    .optional()
    .or(z.literal("")),
  acceptTerms: z.literal(true),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

/**
 * Corpo do pagamento de cartão: só o token gerado pelo Payment Brick no
 * navegador chega aqui — nunca número, validade ou CVV (task 013, seção 8).
 */
export const cardPaymentSchema = z.object({
  token: z.string().min(1).max(200),
  installments: z.number().int().min(1).max(24),
  paymentMethodId: z.string().min(1).max(50),
  issuerId: z.string().max(50).optional(),
  /** Valor exibido no formulário do cartão (mesma regra de `createOrderSchema`). */
  expectedAmountCents,
});

export type CardPaymentInput = z.infer<typeof cardPaymentSchema>;

/**
 * Login do painel administrativo. Só limites de forma: a verificação real
 * (e-mail + scrypt) é do serviço. O teto da senha evita gastar scrypt com
 * corpos enormes.
 */
export const adminLoginSchema = z
  .object({
    email: z.string().trim().min(3).max(254),
    password: z.string().min(1).max(1024),
  })
  .strict();

export type AdminLoginInput = z.infer<typeof adminLoginSchema>;

/**
 * Alteração de preço pelo painel (docs/0013). `.strict()`: moeda, id, versão
 * nova, sessão ou qualquer outro campo enviado pelo navegador é recusado — o
 * servidor decide tudo isso. Os limites de valor são revalidados no serviço.
 */
export const adminPlanPriceChangeSchema = z
  .object({
    planType: planEnum,
    amountCents: z.number().int(),
    expectedVersion: z.number().int().min(0),
  })
  .strict();

export type AdminPlanPriceChangeInput = z.infer<typeof adminPlanPriceChangeSchema>;
