import { describe, it, expect } from "vitest";
import {
  addDays,
  isValidDay,
  resolvePeriod,
  startOfZonedDay,
  zonedDay,
  MAX_CUSTOM_RANGE_DAYS,
} from "@/server/admin/dashboard/period";

/**
 * Períodos do dashboard: dias de São Paulo convertidos em intervalos UTC
 * semiabertos. "Agora" é sempre fixo nos testes.
 */

// 16/12/2026 às 01:30 em São Paulo = 04:30 UTC.
const NOW = new Date("2026-12-16T04:30:00Z");
// 16/12/2026 às 23:30 em São Paulo = 17/12 às 02:30 UTC (já é "amanhã" em UTC).
const LATE_NIGHT = new Date("2026-12-17T02:30:00Z");

describe("dias de São Paulo", () => {
  it("meia-noite de São Paulo é 03:00 UTC (sem horário de verão)", () => {
    expect(startOfZonedDay("2026-12-16").toISOString()).toBe("2026-12-16T03:00:00.000Z");
    expect(startOfZonedDay("2026-07-01").toISOString()).toBe("2026-07-01T03:00:00.000Z");
  });

  it("dia de um instante segue o calendário de São Paulo, não o UTC", () => {
    expect(zonedDay(new Date("2026-12-16T02:59:59.999Z"))).toBe("2026-12-15");
    expect(zonedDay(new Date("2026-12-16T03:00:00.000Z"))).toBe("2026-12-16");
    expect(zonedDay(LATE_NIGHT)).toBe("2026-12-16");
  });

  it("usa o deslocamento histórico quando havia horário de verão (fev/2018: -02:00)", () => {
    expect(startOfZonedDay("2018-02-01").toISOString()).toBe("2018-02-01T02:00:00.000Z");
  });

  it("aritmética e validação de datas", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
    expect(isValidDay("2026-02-28")).toBe(true);
    expect(isValidDay("2026-02-30")).toBe(false);
    expect(isValidDay("2026-2-3")).toBe(false);
    expect(isValidDay(undefined)).toBe(false);
  });
});

describe("resolvePeriod", () => {
  it("hoje: da meia-noite de hoje (inclusive) à de amanhã (exclusiva)", () => {
    const p = resolvePeriod({ periodo: "hoje" }, NOW);
    expect(p.key).toBe("today");
    expect(p.start.toISOString()).toBe("2026-12-16T03:00:00.000Z");
    expect(p.end.toISOString()).toBe("2026-12-17T03:00:00.000Z");
    expect(p.days).toEqual(["2026-12-16"]);
  });

  it("hoje às 23:30 em São Paulo ainda é o mesmo dia, mesmo já sendo amanhã em UTC", () => {
    const p = resolvePeriod({ periodo: "hoje" }, LATE_NIGHT);
    expect(p.from).toBe("2026-12-16");
    expect(p.end.toISOString()).toBe("2026-12-17T03:00:00.000Z");
  });

  it("últimos 7 dias: hoje e os 6 anteriores", () => {
    const p = resolvePeriod({ periodo: "7d" }, NOW);
    expect(p.from).toBe("2026-12-10");
    expect(p.to).toBe("2026-12-16");
    expect(p.days).toHaveLength(7);
    expect(p.start.toISOString()).toBe("2026-12-10T03:00:00.000Z");
  });

  it("últimos 30 dias é o padrão (sem parâmetro ou com valor desconhecido)", () => {
    for (const params of [{}, { periodo: "ontem" }, { periodo: ["7d", "hoje"] as unknown as string }]) {
      const p = resolvePeriod(params, NOW);
      if (Array.isArray((params as { periodo?: unknown }).periodo)) {
        expect(p.key).toBe("7d"); // repetido na URL: vale o primeiro
        continue;
      }
      expect(p.key).toBe("30d");
      expect(p.days).toHaveLength(30);
      expect(p.from).toBe("2026-11-17");
      expect(p.invalidCustom).toBe(false);
    }
  });

  it("personalizado: dias inclusive nas duas pontas", () => {
    const p = resolvePeriod({ periodo: "personalizado", de: "2026-11-30", ate: "2026-12-02" }, NOW);
    expect(p.key).toBe("custom");
    expect(p.days).toEqual(["2026-11-30", "2026-12-01", "2026-12-02"]);
    expect(p.start.toISOString()).toBe("2026-11-30T03:00:00.000Z");
    expect(p.end.toISOString()).toBe("2026-12-03T03:00:00.000Z");
    expect(p.label).toBe("30/11/2026 a 02/12/2026");
  });

  it("personalizado de um dia só", () => {
    const p = resolvePeriod({ periodo: "personalizado", de: "2026-12-01", ate: "2026-12-01" }, NOW);
    expect(p.days).toEqual(["2026-12-01"]);
    expect(p.label).toBe("01/12/2026");
  });

  it.each([
    ["datas invertidas", { de: "2026-12-05", ate: "2026-12-01" }],
    ["data inexistente", { de: "2026-02-30", ate: "2026-03-01" }],
    ["formato errado", { de: "01/12/2026", ate: "2026-12-02" }],
    ["sem datas", {}],
    ["injeção", { de: "2026-12-01' OR 1=1 --", ate: "2026-12-02" }],
  ])("personalizado inválido (%s): volta ao padrão e avisa", (_name, dates) => {
    const p = resolvePeriod({ periodo: "personalizado", ...dates }, NOW);
    expect(p.key).toBe("30d");
    expect(p.invalidCustom).toBe(true);
  });

  it(`personalizado limitado a ${MAX_CUSTOM_RANGE_DAYS} dias`, () => {
    const ok = resolvePeriod({ periodo: "personalizado", de: "2025-12-16", ate: "2026-12-16" }, NOW);
    expect(ok.days).toHaveLength(366);
    expect(ok.key).toBe("custom");
    const tooLong = resolvePeriod({ periodo: "personalizado", de: "2025-12-15", ate: "2026-12-16" }, NOW);
    expect(tooLong.invalidCustom).toBe(true);
  });
});
