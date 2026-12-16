import Link from "next/link";
import { notFound } from "next/navigation";
import "@/styles/presentation.css";
import { requireAdminPage } from "@/server/admin/guard";
import { loadAdminCartDetail, previewCartFrom } from "@/server/admin/carts/detail";
import { buildCartHistory } from "@/server/admin/carts/history";
import { CART_SITUATION_LABEL, PAYMENT_STATE_LABEL } from "@/server/admin/carts/status";
import { resolveExperience } from "@/content/presentation/presets";
import { AdminNav } from "@/components/admin/AdminNav";
import { AdminPageFooter } from "@/components/admin/AdminPageFooter";
import {
  ContentSection,
  PaymentSection,
  PhotosSection,
  PlanSection,
} from "@/components/admin/carts/CartDetailSections";
import { CartHistory } from "@/components/admin/carts/CartHistory";
import { BADGE, PAYMENT_STYLE, SITUATION_STYLE } from "@/components/admin/carts/labels";
import { LetterPreview } from "@/components/create/LetterPreview";
import { CardPreview } from "@/components/card/CardPreview";
import { presentationFontVars } from "@/components/presentation/fonts";

/** Sempre dinâmica: sessão e dados são do momento da requisição. */
export const dynamic = "force-dynamic";

/**
 * Detalhes de uma cartinha (etapa 4, docs/0014). Só leitura. A sessão é
 * validada ANTES de ler o id ou consultar o banco.
 *
 * A prévia é renderizada AQUI, dentro da página protegida, com os mesmos
 * componentes do editor (`LetterPreview` para os estilos 2.0, `CardPreview`
 * para as cartas legadas) em modo prévia: sem tocar música, sem compartilhar.
 * Não existe rota nova: uma cartinha não publicada continua sem nenhum
 * endereço público, e `/c/{slug}` continua com as regras de sempre.
 */
export default async function AdminCartDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireAdminPage();

  const { id } = await params;
  const now = new Date();
  const detail = await loadAdminCartDetail(id, now);
  if (!detail) notFound();

  const history = buildCartHistory(detail, now);
  const previewCart = previewCartFrom(detail.cart);
  const legacy = resolveExperience(detail.cart).kind === "legacy";

  return (
    <div className="space-y-6">
      <AdminNav current="/admin/cartinhas" />
      <header className="space-y-2">
        <Link href="/admin/cartinhas" prefetch={false} className="text-sm text-vinho underline-offset-2 hover:underline">
          ← Todas as cartinhas
        </Link>
        <h1 className="font-serif text-2xl text-vinho sm:text-3xl">
          {detail.cart.title.trim() || <span className="italic text-grafite/50">Sem título</span>}
        </h1>
        <div className="flex flex-wrap gap-1.5">
          <span className={`${BADGE} ${SITUATION_STYLE[detail.situation]}`}>{CART_SITUATION_LABEL[detail.situation]}</span>
          <span className={`${BADGE} ${PAYMENT_STYLE[detail.payment.state]}`}>{PAYMENT_STATE_LABEL[detail.payment.state]}</span>
          {detail.payment.onlyTestPayments ? (
            <span className={`${BADGE} bg-grafite/10 text-grafite/70 ring-grafite/10`}>pagamento de teste</span>
          ) : null}
        </div>
      </header>

      <ContentSection detail={detail} />
      <PhotosSection detail={detail} />
      <PlanSection detail={detail} now={now} />
      <PaymentSection detail={detail} />

      <section aria-labelledby="sec-preview" className="rounded-2xl border border-rosa/30 bg-white p-4 shadow-sm sm:p-6">
        <h2 id="sec-preview" className="font-serif text-lg text-vinho">
          Prévia
        </h2>
        <p className="mt-1 text-xs text-grafite/60">
          A folha da carta como o editor mostra: fotos paradas e música só indicada (nada toca aqui). Campos vazios
          aparecem com o texto de exemplo do editor. Visível só neste painel.
        </p>
        <div className={`mt-4 ${presentationFontVars}`} data-testid="admin-cart-preview">
          {legacy ? <CardPreview cart={previewCart} /> : <LetterPreview cart={previewCart} />}
        </div>
      </section>

      <CartHistory events={history} />

      <AdminPageFooter session={session} />
    </div>
  );
}
