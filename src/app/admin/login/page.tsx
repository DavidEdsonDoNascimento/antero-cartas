import { redirect } from "next/navigation";
import { isAdminConfigured } from "@/server/admin/config";
import { getAdminSessionFromCookies } from "@/server/admin/guard";
import { AdminLoginForm } from "@/components/admin/AdminLoginForm";

/**
 * Sempre dinâmica: as credenciais só existem no runtime do servidor. Estática,
 * a página seria gerada no build (sem as variáveis) e serviria para sempre o
 * resultado de "admin não configurado".
 */
export const dynamic = "force-dynamic";

/**
 * Única página de `/admin` sem `requireAdminPage()`: é por aqui que se entra.
 * Não lê nem exibe dado nenhum além do formulário.
 */
export default async function AdminLoginPage() {
  if (!isAdminConfigured()) {
    return (
      <section className="mx-auto max-w-sm rounded-2xl border border-rosa/30 bg-white p-6 text-center shadow-sm sm:p-8">
        <h1 className="font-serif text-2xl text-vinho">Acesso indisponível</h1>
        <p className="mt-3 text-sm text-grafite/70">
          O acesso administrativo não está configurado neste ambiente.
        </p>
      </section>
    );
  }

  if (await getAdminSessionFromCookies()) redirect("/admin");

  return (
    <section className="mx-auto max-w-sm rounded-2xl border border-rosa/30 bg-white p-6 shadow-sm sm:p-8">
      <h1 className="font-serif text-2xl text-vinho">Entrar no painel</h1>
      <p className="mt-2 text-sm text-grafite/65">
        Use a senha administrativa e o código do aplicativo autenticador.
      </p>
      <AdminLoginForm />
    </section>
  );
}
