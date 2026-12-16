import type { AdminCartDetail } from "@/server/admin/carts/detail";
import { DASHBOARD_TIME_ZONE } from "@/server/admin/dashboard/period";

/**
 * Linha do tempo da cartinha montada SÓ com o que o banco guarda (docs/0014,
 * seção "Histórico"). Pura: recebe os detalhes já carregados.
 *
 * - `confirmed`: o instante está gravado numa coluna que registra exatamente
 *   aquele fato (ex.: `Order.paidAt`).
 * - `inferred`: deduzido de outro dado (ex.: a cartinha entra em pagamento
 *   junto com o primeiro pedido) ou sem horário próprio registrado.
 * - `scheduled`: data futura gravada (fim do prazo de exibição).
 *
 * Nada aqui inventa eventos: o que o sistema não grava (edições do cliente,
 * fotos removidas, troca de música) fica de fora e a página diz isso.
 */

export type HistoryCertainty = "confirmed" | "inferred" | "scheduled";

export interface HistoryEvent {
  /** `null` = o sistema não registra o horário deste fato. */
  at: Date | null;
  /** Posição na linha do tempo (igual a `at` quando há horário). */
  sortAt: Date;
  title: string;
  detail?: string;
  certainty: HistoryCertainty;
  /** De onde o fato vem (coluna/tabela), para quem for conferir. */
  source: string;
}

const PLAN: Record<string, string> = { LIMITED: "Essencial", PERMANENT: "Para Sempre" };
const METHOD: Record<string, string> = { PIX: "Pix", CARD: "cartão", MOCK: "teste" };
const ORDER_END: Record<string, string> = {
  FAILED: "recusado",
  EXPIRED: "expirado",
  CANCELLED: "cancelado",
  REFUNDED: "reembolsado",
  CHARGED_BACK: "contestado (chargeback)",
};
const EMAIL_TYPE: Record<string, string> = { cart_published: "cartinha publicada" };
/** Status do Mercado Pago que indicam reversão do pagamento. */
const REVERSAL_RAW = new Set(["refunded", "charged_back"]);

const brl = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const dateTime = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: DASHBOARD_TIME_ZONE,
});
const when = (d: Date) => dateTime.format(d);

/** Um instante logo depois de `base`, para manter a ordem dos fatos sem horário. */
const after = (base: Date, ms = 1) => new Date(base.getTime() + ms);

export function buildCartHistory(detail: AdminCartDetail, now: Date = new Date()): HistoryEvent[] {
  const events: HistoryEvent[] = [];
  const push = (e: Omit<HistoryEvent, "sortAt"> & { sortAt?: Date }) =>
    events.push({ ...e, sortAt: e.sortAt ?? e.at ?? now });

  push({
    at: detail.createdAt,
    title: "Cartinha criada (rascunho)",
    certainty: "confirmed",
    source: "Cart.createdAt",
  });

  for (const m of detail.media) {
    push({
      at: m.createdAt,
      title: `Foto enviada — hoje na posição ${m.position + 1}`,
      detail: "Só as fotos atuais aparecem: fotos removidas não deixam registro.",
      certainty: "confirmed",
      source: "CartMedia.createdAt",
    });
  }

  const firstOrder = detail.orders[0];
  if (firstOrder) {
    push({
      at: firstOrder.createdAt,
      sortAt: after(firstOrder.createdAt, -1),
      title: "Entrou em pagamento",
      detail: "Deduzido do primeiro pedido: a cartinha passa a aguardar pagamento na mesma operação que cria o pedido.",
      certainty: "inferred",
      source: "Order.createdAt (primeiro pedido)",
    });
  }

  for (const o of detail.orders) {
    const ref = `pedido …${o.id.slice(-6)}`;
    const test = o.provider === "mock" ? " · pagamento de teste" : "";
    push({
      at: o.createdAt,
      title: `Pedido criado (${ref})`,
      detail: `${PLAN[o.planType] ?? o.planType} · ${brl(o.amountCents)} · ${METHOD[o.paymentMethod] ?? o.paymentMethod}${test}`,
      certainty: "confirmed",
      source: "Order.createdAt",
    });

    if (o.providerPaymentId && o.provider !== "mock") {
      const pix = o.paymentMethod === "PIX";
      push({
        at: null,
        sortAt: after(o.createdAt),
        title: pix ? `Cobrança Pix gerada (${ref})` : `Pagamento com cartão enviado ao Mercado Pago (${ref})`,
        detail:
          `Horário não registrado. Id no Mercado Pago: ${o.providerPaymentId}.` +
          (pix && o.pixExpiresAt ? ` Vencimento informado: ${when(o.pixExpiresAt)}.` : ""),
        certainty: "inferred",
        source: "Order.providerPaymentId",
      });
    }

    for (const ev of o.paymentEvents) {
      push({
        at: ev.createdAt,
        title: `Notificação do Mercado Pago recebida (${ref})`,
        detail:
          `Status informado: ${ev.rawStatus ?? "não informado"}.` +
          (ev.processedAt ? "" : " Não concluída: o processamento foi interrompido e depende de um reenvio."),
        certainty: "confirmed",
        source: "PaymentEvent.createdAt",
      });
    }

    if (o.paidAt) {
      push({
        at: o.paidAt,
        title: `Pagamento aprovado (${ref})`,
        detail: `${brl(o.amountCents)}${test}`,
        certainty: "confirmed",
        source: "Order.paidAt",
      });
    }

    const end = ORDER_END[o.status];
    if (end) {
      const reversal = o.status === "REFUNDED" || o.status === "CHARGED_BACK";
      const evidence = reversal
        ? [...o.paymentEvents].reverse().find((ev) => ev.rawStatus && REVERSAL_RAW.has(ev.rawStatus))
        : undefined;
      if (evidence) {
        push({
          at: evidence.createdAt,
          sortAt: after(evidence.createdAt),
          title: `Pagamento ${end} (${ref})`,
          detail: "Horário da notificação do Mercado Pago que informou a reversão.",
          certainty: "confirmed",
          source: "PaymentEvent.createdAt",
        });
      } else {
        push({
          at: null,
          sortAt: o.updatedAt,
          title: `Pedido ${end} (${ref})`,
          detail: `O sistema não grava quando isso aconteceu. Última atualização do pedido: ${when(o.updatedAt)}.`,
          certainty: "inferred",
          source: "Order.status / Order.updatedAt",
        });
      }
    }

    for (const email of o.emails) {
      const label = EMAIL_TYPE[email.type] ?? email.type;
      if (email.sentAt) {
        push({
          at: email.sentAt,
          title: `E-mail “${label}” enviado ao comprador (${ref})`,
          certainty: "confirmed",
          source: "EmailDelivery.sentAt",
        });
      } else {
        push({
          at: email.createdAt,
          title: `E-mail “${label}” não enviado (${ref})`,
          detail: `Situação: ${email.status} · ${email.attempts} tentativa(s).`,
          certainty: "confirmed",
          source: "EmailDelivery.createdAt",
        });
      }
    }
  }

  if (detail.publishedAt) {
    push({
      at: detail.publishedAt,
      sortAt: after(detail.publishedAt),
      title: "Cartinha publicada",
      detail: "A data de publicação é a data da aprovação do pagamento.",
      certainty: "confirmed",
      source: "Cart.publishedAt",
    });
  }

  if (detail.expiresAt) {
    const past = detail.expiresAt.getTime() < now.getTime();
    push({
      at: detail.expiresAt,
      title: past ? "Prazo de exibição terminou" : "Prazo de exibição termina",
      certainty: past ? "confirmed" : "scheduled",
      source: "Cart.expiresAt",
    });
  }

  for (const a of detail.audit) {
    push({
      at: a.createdAt,
      title: `Ação administrativa: ${a.action}`,
      detail: a.sessionRef ? `Sessão …${a.sessionRef}` : undefined,
      certainty: "confirmed",
      source: "AdminAuditLog",
    });
  }

  push({
    at: detail.updatedAt,
    sortAt: after(detail.updatedAt, 2),
    title: "Última escrita registrada na cartinha",
    detail:
      "O sistema guarda só o horário da última escrita, não o que mudou: pode ser uma edição do cliente, a criação de um pedido ou a publicação.",
    certainty: "confirmed",
    source: "Cart.updatedAt",
  });

  return events.sort((a, b) => a.sortAt.getTime() - b.sortAt.getTime());
}
