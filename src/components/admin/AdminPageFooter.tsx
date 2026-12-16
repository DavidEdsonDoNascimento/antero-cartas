import type { AdminSessionInfo } from "@/server/admin/session";
import { AdminSessionActions } from "@/components/admin/AdminSessionActions";
import { formatDateTime } from "@/components/admin/dashboard/format";

/** Rodapé comum às páginas protegidas: dados da sessão, "Sair" e "Encerrar todas". */
export function AdminPageFooter({ session }: { session: AdminSessionInfo }) {
  return (
    <footer className="text-xs text-grafite/55">
      <p>
        Sessão iniciada em {formatDateTime(session.createdAt)} · expira no máximo em{" "}
        {formatDateTime(session.expiresAt)} (ou após 2 horas sem atividade).
      </p>
      <AdminSessionActions />
    </footer>
  );
}
