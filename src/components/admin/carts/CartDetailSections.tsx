import type { ReactNode } from "react";
import type { AdminCartDetail } from "@/server/admin/carts/detail";
import { PUBLIC_ACCESS_LABEL } from "@/server/admin/carts/status";
import { recipients } from "@/content/recipients";
import { occasions } from "@/content/occasions";
import { EFFECT_LABELS, isPresentationId, resolveExperience, getPreset } from "@/content/presentation/presets";
import { getTheme } from "@/content/themes";
import {
  METHOD_LABEL,
  ORDER_STATUS_LABEL,
  PLAN_LABEL,
  formatBRL,
  formatDateTimeFull,
} from "@/components/admin/dashboard/format";
import { BADGE } from "./labels";

/** Seções da página de detalhes. Só exibição: nenhuma ação, nenhum formulário. */

const SECTION = "rounded-2xl border border-rosa/30 bg-white p-4 shadow-sm sm:p-6";
const H2 = "font-serif text-lg text-vinho";
const EMPTY = <span className="text-grafite/45">—</span>;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-2 sm:grid-cols-[11rem_1fr] sm:gap-4">
      <dt className="text-xs font-medium uppercase tracking-wide text-grafite/55 sm:pt-0.5">{label}</dt>
      <dd className="min-w-0 break-words text-sm text-grafite">{children}</dd>
    </div>
  );
}

const date = (d: Date | null) => (d ? formatDateTimeFull(d) : EMPTY);
const text = (s: string | null | undefined) => (s && s.trim() ? s : EMPTY);

export function ContentSection({ detail }: { detail: AdminCartDetail }) {
  const c = detail.cart;
  const recipientType = c.recipientType ? (recipients.find((r) => r.id === c.recipientType)?.label ?? c.recipientType) : null;
  const occasion = c.occasion ? (occasions.find((o) => o.id === c.occasion)?.label ?? c.occasion) : null;
  const experience = resolveExperience(c);
  const music = c.music;

  return (
    <section aria-labelledby="sec-content" className={SECTION}>
      <h2 id="sec-content" className={H2}>
        Conteúdo
      </h2>
      <dl className="mt-2 divide-y divide-rosa/15">
        <Row label="Título">{text(c.title)}</Row>
        <Row label="Destinatário">
          {text(c.recipientName)}
          {recipientType ? <span className="text-grafite/60"> · {recipientType}</span> : null}
        </Row>
        <Row label="Remetente">{text(c.senderName)}</Row>
        <Row label="Assinatura">{text(c.signature)}</Row>
        <Row label="Ocasião">{occasion ?? EMPTY}</Row>
        <Row label="Mensagem">
          {c.message.trim() ? (
            <>
              <p className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-lg bg-creme/60 p-3 text-sm leading-relaxed">
                {c.message}
              </p>
              <p className="mt-1 text-xs text-grafite/55">{c.message.length} caracteres</p>
            </>
          ) : (
            EMPTY
          )}
        </Row>
        <Row label="Apresentação">
          {experience.kind === "legacy" ? (
            <>
              Carta anterior à 2.0 (renderizador antigo) · tema {getTheme(c.theme).label}
            </>
          ) : (
            <>
              Estilo {isPresentationId(c.presentation) ? getPreset(c.presentation).label : `desconhecido (${c.presentation}), aberto como ${experience.preset.label}`}
              {" · "}efeito {EFFECT_LABELS[experience.effect]}
            </>
          )}
        </Row>
        <Row label="Contador">
          {c.showRelationshipCounter && c.relationshipStartDate
            ? `Ligado, desde ${formatDateTimeFull(new Date(c.relationshipStartDate))}`
            : "Desligado"}
        </Row>
        <Row label="Música">
          {music ? (
            <div className="flex items-start gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- miniatura do YouTube (i.ytimg.com, liberado na CSP) */}
              <img
                src={music.thumbnailUrl ?? `https://i.ytimg.com/vi/${music.videoId}/mqdefault.jpg`}
                alt=""
                width={96}
                height={54}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="h-[54px] w-24 shrink-0 rounded object-cover"
              />
              <div className="min-w-0">
                <p>{music.title ?? "Sem título (link colado)"}</p>
                <p className="text-xs text-grafite/60">
                  {music.channelTitle ? `${music.channelTitle} · ` : ""}
                  {music.source === "search" ? "escolhida na busca" : "link colado"} · vídeo{" "}
                  <span className="font-mono">{music.videoId}</span>
                </p>
                <a
                  href={music.youtubeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-vinho underline underline-offset-2"
                >
                  Abrir no YouTube
                </a>
              </div>
            </div>
          ) : (
            "Sem música"
          )}
        </Row>
        <Row label="Criada em">{date(detail.createdAt)}</Row>
        <Row label="Última escrita">{date(detail.updatedAt)}</Row>
        <Row label="Publicada em">{date(detail.publishedAt)}</Row>
      </dl>
    </section>
  );
}

export function PhotosSection({ detail }: { detail: AdminCartDetail }) {
  return (
    <section aria-labelledby="sec-photos" className={SECTION}>
      <h2 id="sec-photos" className={H2}>
        Fotos ({detail.media.length})
      </h2>
      {detail.media.length === 0 ? (
        <p className="mt-2 text-sm text-grafite/60">Nenhuma foto vinculada.</p>
      ) : (
        <ol className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {detail.media.map((m) => (
            <li key={m.id} className="overflow-hidden rounded-xl border border-rosa/25 bg-creme/40">
              {/* eslint-disable-next-line @next/next/no-img-element -- mesma URL da carta pública */}
              <img src={m.url} alt={`Foto ${m.position + 1}`} loading="lazy" className="aspect-square w-full object-cover" />
              <div className="space-y-0.5 p-2 text-xs text-grafite/70">
                <p className="font-medium text-grafite">
                  {m.position + 1}ª {m.position === 0 ? "· capa" : ""}
                </p>
                <p>
                  {m.mimeType.replace("image/", "").toUpperCase()} · {(m.sizeBytes / 1024).toFixed(0)} KB
                  {m.width && m.height ? ` · ${m.width}×${m.height}` : ""}
                </p>
                <p>
                  {m.framing
                    ? `Enquadramento: foco ${Math.round(m.framing.x * 100)}%/${Math.round(m.framing.y * 100)}%, zoom ${m.framing.zoom.toFixed(2)}×`
                    : "Sem ajuste de enquadramento"}
                </p>
                <p>Enviada {formatDateTimeFull(m.createdAt)}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function PlanSection({ detail, now }: { detail: AdminCartDetail; now: Date }) {
  const plan = detail.planType ? (PLAN_LABEL[detail.planType] ?? detail.planType) : null;
  return (
    <section aria-labelledby="sec-plan" className={SECTION}>
      <h2 id="sec-plan" className={H2}>
        Plano e publicação
      </h2>
      <dl className="mt-2 divide-y divide-rosa/15">
        <Row label="Plano">
          {plan ?? EMPTY}
          {detail.planType && detail.status !== "PUBLISHED" ? (
            <span className="text-grafite/60"> · escolhido no editor, ainda não pago</span>
          ) : null}
        </Row>
        <Row label="Acesso público">{PUBLIC_ACCESS_LABEL[detail.publicAccess]}</Row>
        <Row label="Validade">
          {detail.status !== "PUBLISHED"
            ? EMPTY
            : detail.expiresAt
              ? `${detail.expiresAt.getTime() < now.getTime() ? "Expirou em" : "Até"} ${formatDateTimeFull(detail.expiresAt)}`
              : "Sem expiração"}
        </Row>
        <Row label="Link da cartinha">
          {detail.publicUrl ? (
            <a href={detail.publicUrl} target="_blank" rel="noopener noreferrer" className="break-all text-vinho underline underline-offset-2">
              {detail.publicUrl}
            </a>
          ) : (
            EMPTY
          )}
        </Row>
        <Row label="Prévia pública">
          {detail.giftUrl ? (
            <>
              <span className="break-all">{detail.giftUrl}</span>
              <span className="block text-xs text-grafite/60">
                {detail.sharePreviewVersion === 1
                  ? "Mostra a 1ª foto e o começo da mensagem (o cliente aceitou o aviso)."
                  : "Prévia genérica, sem conteúdo da carta."}
              </span>
            </>
          ) : (
            EMPTY
          )}
        </Row>
        <Row label="Id da cartinha">
          <span className="font-mono text-xs">{detail.id}</span>
        </Row>
      </dl>
    </section>
  );
}

const ORDER_STATUS_STYLE: Record<string, string> = {
  PAID: "bg-emerald-50 text-emerald-800 ring-emerald-600/20",
  PENDING: "bg-amber-50 text-amber-900 ring-amber-600/20",
  REFUNDED: "bg-rose-50 text-rose-800 ring-rose-600/20",
  CHARGED_BACK: "bg-rose-50 text-rose-800 ring-rose-600/20",
};

export function PaymentSection({ detail }: { detail: AdminCartDetail }) {
  const buyers = [...new Map(detail.orders.map((o) => [`${o.customerName}\u0000${o.customerEmail}`, o])).values()];
  return (
    <section aria-labelledby="sec-payment" className={SECTION}>
      <h2 id="sec-payment" className={H2}>
        Cliente e pagamento
      </h2>
      {detail.orders.length === 0 ? (
        <p className="mt-2 text-sm text-grafite/60">
          Nenhum pedido: a cartinha nunca chegou ao pagamento, então não há comprador registrado.
        </p>
      ) : (
        <>
          <dl className="mt-2 divide-y divide-rosa/15">
            <Row label={buyers.length > 1 ? "Compradores" : "Comprador"}>
              <ul className="space-y-0.5">
                {buyers.map((b) => (
                  <li key={b.id}>
                    {b.customerName} <span className="break-all text-grafite/65">&lt;{b.customerEmail}&gt;</span>
                  </li>
                ))}
              </ul>
            </Row>
            {detail.payment.paidCount > 1 ? (
              <Row label="Atenção">
                <span className="font-medium text-amber-900">
                  {detail.payment.paidCount} pedidos pagos para a mesma cartinha (cobrança duplicada).
                </span>
              </Row>
            ) : null}
          </dl>
          <ol className="mt-3 space-y-3">
            {detail.orders.map((o, i) => (
              <li key={o.id} className="rounded-xl border border-rosa/25 bg-creme/30 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">Pedido {i + 1}</span>
                  <span className={`${BADGE} ${ORDER_STATUS_STYLE[o.status] ?? "bg-grafite/5 text-grafite/75 ring-grafite/15"}`}>
                    {ORDER_STATUS_LABEL[o.status] ?? o.status}
                  </span>
                  {o.provider === "mock" ? (
                    <span className={`${BADGE} bg-grafite/10 text-grafite/70 ring-grafite/10`}>teste</span>
                  ) : null}
                  <span className="ml-auto font-medium tabular-nums">{formatBRL(o.amountCents)}</span>
                </div>
                <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs text-grafite/75 sm:grid-cols-2">
                  <div>
                    <dt className="inline text-grafite/55">Plano: </dt>
                    <dd className="inline">
                      {PLAN_LABEL[o.planType] ?? o.planType}
                      {o.planPriceVersion ? ` (preço v${o.planPriceVersion})` : ""}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-grafite/55">Meio: </dt>
                    <dd className="inline">{METHOD_LABEL[o.paymentMethod] ?? (o.paymentMethod === "MOCK" ? "Teste" : o.paymentMethod)}</dd>
                  </div>
                  <div>
                    <dt className="inline text-grafite/55">Criado: </dt>
                    <dd className="inline">{formatDateTimeFull(o.createdAt)}</dd>
                  </div>
                  <div>
                    <dt className="inline text-grafite/55">Aprovado: </dt>
                    <dd className="inline">{o.paidAt ? formatDateTimeFull(o.paidAt) : "—"}</dd>
                  </div>
                  <div>
                    <dt className="inline text-grafite/55">Comprador: </dt>
                    <dd className="inline break-all">{o.customerName} &lt;{o.customerEmail}&gt;</dd>
                  </div>
                  <div>
                    <dt className="inline text-grafite/55">Última atualização: </dt>
                    <dd className="inline">{formatDateTimeFull(o.updatedAt)}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="inline text-grafite/55">Id do pedido: </dt>
                    <dd className="inline font-mono break-all">{o.id}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="inline text-grafite/55">Id no Mercado Pago: </dt>
                    <dd className="inline font-mono break-all">{o.providerPaymentId ?? "— (nenhuma cobrança gerada)"}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs text-grafite/55">
            CPF, telefone, dados do Pix e do cartão não são exibidos. Estornos parciais não são registrados: confira
            valores no painel do Mercado Pago.
          </p>
        </>
      )}
    </section>
  );
}
