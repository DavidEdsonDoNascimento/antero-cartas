import { formatBRL } from "@/config/plans";
import { DASHBOARD_TIME_ZONE } from "@/server/admin/dashboard/period";

/** Formatação do dashboard: sempre pt-BR e horário de São Paulo. */

export { formatBRL };

const integer = new Intl.NumberFormat("pt-BR");
export const formatCount = (n: number) => integer.format(n);

const dateTime = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: DASHBOARD_TIME_ZONE,
});
export const formatDateTime = (d: Date) => dateTime.format(d);

const fullDate = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: DASHBOARD_TIME_ZONE });
export const formatDate = (d: Date) => fullDate.format(d);

const fullDateTime = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: DASHBOARD_TIME_ZONE,
});
/** `16/12/2026, 14:16` (horário de Brasília). */
export const formatDateTimeFull = (d: Date) => fullDateTime.format(d);

/** `YYYY-MM-DD` (já no calendário de São Paulo) → `dd/mm`. */
export function formatDayShort(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

/** `YYYY-MM-DD` → `seg., 14/12`. */
const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" });
export function formatDayLong(day: string): string {
  return `${weekday.format(new Date(`${day}T12:00:00Z`))} ${formatDayShort(day)}`;
}

export const ORDER_STATUS_LABEL: Record<string, string> = {
  PENDING: "Aguardando pagamento",
  PAID: "Pago",
  FAILED: "Recusado",
  REFUNDED: "Reembolsado",
  EXPIRED: "Expirado",
  CANCELLED: "Cancelado",
  CHARGED_BACK: "Chargeback",
};

export const PLAN_LABEL: Record<string, string> = {
  LIMITED: "Essencial",
  PERMANENT: "Para Sempre",
};

export const METHOD_LABEL: Record<string, string> = { PIX: "Pix", CARD: "Cartão" };
