import { requireAdminPage } from "@/server/admin/guard";
import { AdminSessionActions } from "@/components/admin/AdminSessionActions";

/**
 * Sempre dinâmica: as credenciais só existem no runtime do servidor. Estática,
 * a página seria gerada no build (sem as variáveis) e serviria para sempre o
 * resultado de "admin não configurado".
 */
export const dynamic = "force-dynamic";

const dateTime = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

/**
 * Estrutura inicial do painel (etapa 1: só o acesso). Os módulos de gestão
 * entram em etapas seguintes, cada um chamando `requireAdminPage()`.
 */
export default async function AdminHomePage() {
  const session = await requireAdminPage();

  return (
    <section className="rounded-2xl border border-rosa/30 bg-white p-6 shadow-sm sm:p-8">
      <h1 className="font-serif text-2xl text-vinho sm:text-3xl">Painel Administrativo — Antero Cartas</h1>
      <p className="mt-3 text-grafite/75">
        O acesso administrativo está funcionando. Os módulos de gestão serão implementados nas
        próximas etapas.
      </p>

      <dl className="mt-6 grid gap-3 rounded-xl bg-creme-dark/60 p-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-grafite/55">Sessão iniciada em</dt>
          <dd className="font-medium">{dateTime.format(session.createdAt)}</dd>
        </div>
        <div>
          <dt className="text-grafite/55">Expira no máximo em</dt>
          <dd className="font-medium">{dateTime.format(session.expiresAt)}</dd>
        </div>
      </dl>
      <p className="mt-2 text-xs text-grafite/50">
        Sem atividade por 2 horas, a sessão também expira.
      </p>

      <AdminSessionActions />
    </section>
  );
}
