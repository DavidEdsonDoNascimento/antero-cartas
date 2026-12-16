import "@/styles/paper-light.css";
import { TrackView } from "@/components/analytics/TrackView";
import { Header } from "@/components/landing/Header";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { ThemeShowcase } from "@/components/landing/ThemeShowcase";
import { Plans } from "@/components/landing/Plans";
import { Faq } from "@/components/landing/Faq";
import { FinalCta } from "@/components/landing/FinalCta";
import { Footer } from "@/components/landing/Footer";
import { dmSans, fraunces } from "@/components/landing/fonts";
import { getPublicPlanPrices } from "@/server/pricing/planPrices";

/**
 * Renderizada a cada requisição: o preço dos planos é alterado pelo painel
 * sem deploy (docs/0013), então a página não pode ser congelada no build.
 * O custo é uma consulta trivial ao banco por visita.
 */
export const dynamic = "force-dynamic";

async function loadPrices() {
  try {
    return await getPublicPlanPrices();
  } catch (err) {
    // Sem banco, a landing continua no ar; só o valor deixa de aparecer.
    console.error("[landing] preços indisponíveis", err);
    return null;
  }
}

/**
 * Landing "Papel e Luz". Tokens, fontes e estilos vivem sob `.pl` e só existem
 * nesta página: o app, o checkout e as cartas publicadas não são afetados.
 */
export default async function Home() {
  const prices = await loadPrices();
  return (
    <div className={`pl ${fraunces.variable} ${dmSans.variable}`}>
      <TrackView event="landing_viewed" />
      <a href="#conteudo" className="pl-skip">
        Pular para o conteúdo
      </a>
      <Header />

      <main id="conteudo">
        <Hero />
        <HowItWorks />
        <ThemeShowcase />
        <Plans prices={prices} />
        <Faq />
        <FinalCta />
      </main>

      <Footer />
    </div>
  );
}
