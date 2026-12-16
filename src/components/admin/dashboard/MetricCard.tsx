import type { ReactNode } from "react";

/**
 * Um indicador: rótulo, número principal e, abaixo, de onde ele vem (a data de
 * referência) e detalhes curtos. O número fica no texto, nunca só em cor.
 */
export function MetricCard({
  label,
  value,
  basis,
  children,
  emphasis = false,
}: {
  label: string;
  value: ReactNode;
  /** Que data define o período deste indicador. */
  basis: string;
  children?: ReactNode;
  emphasis?: boolean;
}) {
  return (
    <div
      className={`flex flex-col rounded-2xl border p-4 shadow-sm sm:p-5 ${
        emphasis ? "border-vinho/25 bg-white" : "border-rosa/30 bg-white/80"
      }`}
    >
      <dt className="text-sm font-medium text-grafite/70">{label}</dt>
      <dd className={`mt-1 font-serif tabular-nums ${emphasis ? "text-3xl text-vinho" : "text-2xl text-grafite"}`}>
        {value}
      </dd>
      {children ? <dd className="mt-2 space-y-0.5 text-xs text-grafite/70">{children}</dd> : null}
      <dd className="mt-auto pt-3 text-[11px] uppercase tracking-wide text-grafite/45">{basis}</dd>
    </div>
  );
}
