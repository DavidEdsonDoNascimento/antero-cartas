/**
 * Períodos do dashboard administrativo — módulo puro (sem banco, sem relógio
 * implícito: `now` é sempre um parâmetro).
 *
 * Os dias são os do calendário de `America/Sao_Paulo`; o banco guarda UTC
 * (`TIMESTAMP(3)` sem fuso, escrito pelo Prisma em UTC). Por isso cada
 * período vira um intervalo semiaberto de instantes UTC `[start, end)`:
 * "hoje" começa à meia-noite de São Paulo (03:00 UTC enquanto o Brasil não
 * tem horário de verão) e termina na meia-noite seguinte, exclusiva.
 *
 * O deslocamento do fuso é calculado pelo `Intl` a cada data, não fixado em
 * -03:00: se o horário de verão voltar, o cálculo continua certo.
 */

export const DASHBOARD_TIME_ZONE = "America/Sao_Paulo";

/** Maior período personalizado aceito, em dias (inclusive). */
export const MAX_CUSTOM_RANGE_DAYS = 366;

export type PeriodPreset = "today" | "7d" | "30d";
export type PeriodKey = PeriodPreset | "custom";

export const DEFAULT_PERIOD: PeriodPreset = "30d";

export const PRESET_LABELS: Record<PeriodPreset, string> = {
  today: "Hoje",
  "7d": "Últimos 7 dias",
  "30d": "Últimos 30 dias",
};

const PRESET_DAYS: Record<PeriodPreset, number> = { today: 1, "7d": 7, "30d": 30 };

export interface DashboardPeriod {
  key: PeriodKey;
  /** Primeiro dia (São Paulo), `YYYY-MM-DD`. */
  from: string;
  /** Último dia (São Paulo), inclusive, `YYYY-MM-DD`. */
  to: string;
  /** Início do primeiro dia, em UTC (inclusive). */
  start: Date;
  /** Meia-noite depois do último dia, em UTC (exclusiva). */
  end: Date;
  /** Todos os dias do período, em ordem, `YYYY-MM-DD`. */
  days: string[];
  label: string;
  /** Período personalizado inválido que foi trocado pelo padrão. */
  invalidCustom: boolean;
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Dia do calendário de São Paulo em que cai o instante. */
export function zonedDay(instant: Date, timeZone = DASHBOARD_TIME_ZONE): string {
  // en-CA formata como YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/** Deslocamento (ms) do fuso em relação ao UTC naquele instante. */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Instante UTC da meia-noite (São Paulo) do dia `YYYY-MM-DD`. */
export function startOfZonedDay(day: string, timeZone = DASHBOARD_TIME_ZONE): Date {
  const m = ISO_DAY.exec(day);
  if (!m) throw new Error(`Dia inválido: ${day}`);
  const naive = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // Duas passadas: a primeira estimativa usa o deslocamento do instante
  // "ingênuo"; a segunda corrige se a meia-noite cair do outro lado de uma
  // mudança de horário.
  let guess = naive - zoneOffsetMs(new Date(naive), timeZone);
  guess = naive - zoneOffsetMs(new Date(guess), timeZone);
  return new Date(guess);
}

/** Soma dias a um `YYYY-MM-DD` (aritmética de calendário, sem fuso). */
export function addDays(day: string, amount: number): string {
  const m = ISO_DAY.exec(day);
  if (!m) throw new Error(`Dia inválido: ${day}`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + amount));
  return d.toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` que existe de verdade no calendário (rejeita 2026-02-30). */
export function isValidDay(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DAY.test(value)) return false;
  return addDays(value, 0) === value;
}

function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

const shortDay = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

function formatDay(day: string): string {
  return shortDay.format(new Date(`${day}T12:00:00Z`));
}

function build(key: PeriodKey, from: string, to: string, invalidCustom = false): DashboardPeriod {
  const label =
    key === "custom"
      ? from === to
        ? formatDay(from)
        : `${formatDay(from)} a ${formatDay(to)}`
      : PRESET_LABELS[key];
  return {
    key,
    from,
    to,
    start: startOfZonedDay(from),
    end: startOfZonedDay(addDays(to, 1)),
    days: daysBetween(from, to),
    label,
    invalidCustom,
  };
}

function presetPeriod(preset: PeriodPreset, now: Date, invalidCustom = false): DashboardPeriod {
  const today = zonedDay(now);
  return build(preset, addDays(today, -(PRESET_DAYS[preset] - 1)), today, invalidCustom);
}

type SearchParams = Record<string, string | string[] | undefined>;

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Lê `?periodo=hoje|7d|30d|personalizado&de=YYYY-MM-DD&ate=YYYY-MM-DD`.
 * Qualquer coisa fora disso cai no padrão (últimos 30 dias); um período
 * personalizado inválido também, com `invalidCustom` para a tela avisar.
 */
export function resolvePeriod(params: SearchParams, now: Date): DashboardPeriod {
  const raw = single(params.periodo);
  if (raw === "hoje") return presetPeriod("today", now);
  if (raw === "7d" || raw === "30d") return presetPeriod(raw, now);
  if (raw !== "personalizado") return presetPeriod(DEFAULT_PERIOD, now);

  const from = single(params.de);
  const to = single(params.ate);
  if (!isValidDay(from) || !isValidDay(to) || from > to) {
    return presetPeriod(DEFAULT_PERIOD, now, true);
  }
  if (daysBetween(from, to).length > MAX_CUSTOM_RANGE_DAYS) {
    return presetPeriod(DEFAULT_PERIOD, now, true);
  }
  return build("custom", from, to);
}

/** Valor de `?periodo=` de cada atalho. */
export const PRESET_QUERY: Record<PeriodPreset, string> = { today: "hoje", "7d": "7d", "30d": "30d" };
