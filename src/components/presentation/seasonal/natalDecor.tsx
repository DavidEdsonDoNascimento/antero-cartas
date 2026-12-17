/**
 * Ilustrações do tema Natal "Laço de Presente" (D81): pinho, laranja seca,
 * canela, estrelas de papel dobrado, flocos de papel recortado e a fita
 * desfeita sobre a mesa. SVG autoral, sem imagem externa, sem biblioteca.
 *
 * Toda geometria é calculada uma vez, no carregamento do módulo, sem
 * `Math.random`: o HTML do servidor e o do navegador são idênticos.
 * Decorativas (`aria-hidden`). `uid` namespaceia os `<defs>`.
 */
import type { CSSProperties } from "react";

interface DecorProps {
  uid: string;
  className?: string;
  style?: CSSProperties;
}

const svgBase = { "aria-hidden": true, focusable: false } as const;

const r1 = (n: number) => Math.round(n * 10) / 10;

/* ------------------------------------------------------- Estrela de papel --- */

/**
 * Estrela de cinco pontas de papel dobrado (origami): cada ponta tem uma face
 * clara e uma escura, e a dobra central dá o volume.
 */
const STAR_FACETS = (() => {
  const cx = 50;
  const cy = 52;
  const outer = 47;
  const inner = 20;
  const pt = (deg: number, r: number) => {
    const a = (deg * Math.PI) / 180;
    return [r1(cx + r * Math.cos(a)), r1(cy + r * Math.sin(a))];
  };
  const light: string[] = [];
  const dark: string[] = [];
  for (let i = 0; i < 5; i++) {
    const tip = pt(-90 + 72 * i, outer);
    const left = pt(-90 + 72 * i - 36, inner);
    const right = pt(-90 + 72 * i + 36, inner);
    light.push(`M${cx} ${cy}L${left.join(" ")}L${tip.join(" ")}Z`);
    dark.push(`M${cx} ${cy}L${tip.join(" ")}L${right.join(" ")}Z`);
  }
  const outline = Array.from({ length: 10 }, (_, i) => pt(-90 + 36 * i, i % 2 ? inner : outer).join(" "));
  return { light: light.join(""), dark: dark.join(""), outline: `M${outline.join("L")}Z` };
})();

export function PaperStar({
  colors,
  className,
  style,
}: {
  /** [face clara, face escura]. */
  colors: [string, string];
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg viewBox="0 0 100 100" className={className} style={style} {...svgBase}>
      <path d={STAR_FACETS.light} fill={colors[0]} />
      <path d={STAR_FACETS.dark} fill={colors[1]} />
      <path d={STAR_FACETS.outline} fill="none" stroke="#3a1a10" strokeOpacity=".16" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}

/* ----------------------------------------------------- Floco de papel --- */

/** Um braço do floco recortado em papel; repetido seis vezes. */
const FLAKE_ARM =
  "M28.6 30V9.5l-2.2 2.2-1.4-1.4L28.6 6.7V4h2.8v2.7l3.6 3.6-1.4 1.4-2.2-2.2V16l4.3-4.3 1.4 1.4-5.7 5.7V30Z";

export function PaperSnowflake({ color, className, style }: { color: string; className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 60 60" className={className} style={style} {...svgBase}>
      <g fill={color} stroke="#6a5444" strokeOpacity=".55" strokeWidth="1" strokeLinejoin="round">
        {[0, 60, 120, 180, 240, 300].map((deg) => (
          <path key={deg} d={FLAKE_ARM} transform={`rotate(${deg} 30 30)`} />
        ))}
        <circle cx="30" cy="30" r="3.4" />
      </g>
    </svg>
  );
}

/* ------------------------------------------------------- Raminho de pinho --- */

/** Variação determinística (0–1) para as agulhas não saírem iguais, como espinha de peixe. */
const jitter = (i: number) => {
  const x = Math.sin(i * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * Agulhas ao longo de uma curva quadrática, em três camadas: as de trás (mais
 * escuras e abertas), as do meio e as da frente (mais claras, apontando para a
 * ponta do galho), como num raminho de pinheiro de verdade.
 */
function needles(
  p0: [number, number],
  c: [number, number],
  p1: [number, number],
  { from = 0.03, to = 0.99, step = 0.022, length = 17, seed = 0 } = {},
) {
  const layers: [string[], string[], string[]] = [[], [], []];
  let i = seed;
  for (let t = from; t <= to; t += step) {
    const x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * c[0] + t ** 2 * p1[0];
    const y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * c[1] + t ** 2 * p1[1];
    const dx = 2 * (1 - t) * (c[0] - p0[0]) + 2 * t * (p1[0] - c[0]);
    const dy = 2 * (1 - t) * (c[1] - p0[1]) + 2 * t * (p1[1] - c[1]);
    const ang = Math.atan2(dy, dx);
    // Mais curtas na ponta, como num galho de verdade.
    const taper = 0.5 + 0.5 * Math.min(1, (1 - t) * 1.7);
    for (const side of [-1, 1]) {
      for (let layer = 0; layer < 3; layer++) {
        i++;
        const spread = [62, 46, 30][layer] + (jitter(i) - 0.5) * 16;
        const len = length * taper * [1, 0.92, 0.8][layer] * (0.82 + 0.3 * jitter(i + 7));
        const a = ang + side * ((spread * Math.PI) / 180);
        // Agulha levemente curva: o ponto de controle sai um pouco para fora.
        const mx = x + Math.cos(a + side * 0.12) * len * 0.55;
        const my = y + Math.sin(a + side * 0.12) * len * 0.55;
        const ex = x + Math.cos(a) * len;
        const ey = y + Math.sin(a) * len;
        layers[layer].push(`M${r1(x)} ${r1(y)}Q${r1(mx)} ${r1(my)} ${r1(ex)} ${r1(ey)}`);
      }
    }
  }
  return layers.map((l) => l.join("")) as [string, string, string];
}

const PINE = (() => {
  const branches = [
    needles([8, 150], [70, 92], [196, 26], { seed: 0 }),
    needles([74, 98], [96, 58], [92, 20], { length: 13, step: 0.045, seed: 500 }),
    needles([128, 66], [168, 72], [206, 94], { length: 12, step: 0.05, seed: 900 }),
  ];
  return {
    twigs: "M8 150Q70 92 196 26M74 98Q96 58 92 20M128 66Q168 72 206 94",
    back: branches.map((b) => b[0]).join(""),
    mid: branches.map((b) => b[1]).join(""),
    front: branches.map((b) => b[2]).join(""),
  };
})();

export function PineSprig({ uid, className, style }: DecorProps) {
  const g = `${uid}-pine`;
  return (
    <svg viewBox="0 0 220 170" className={className} style={style} {...svgBase}>
      <defs>
        <linearGradient id={g} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#3b7155" />
          <stop offset="1" stopColor="#5b9474" />
        </linearGradient>
      </defs>
      <path d={PINE.back} stroke="#173a2b" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      <path d={PINE.twigs} stroke="#6b4a2e" strokeWidth="3" strokeLinecap="round" fill="none" />
      <path d={PINE.mid} stroke="#2a5a42" strokeWidth="2.4" strokeLinecap="round" fill="none" />
      <path d={PINE.front} stroke={`url(#${g})`} strokeWidth="2.1" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/* --------------------------------------------------------- Laranja seca --- */

const ORANGE_SEGMENTS = (() => {
  const out: string[] = [];
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a0 = ((i / n) * 360 + 3) * (Math.PI / 180);
    const a1 = (((i + 1) / n) * 360 - 3) * (Math.PI / 180);
    const am = (a0 + a1) / 2;
    const p = (a: number, r: number) => `${r1(40 + r * Math.cos(a))} ${r1(40 + r * Math.sin(a))}`;
    out.push(`M${p(am, 5)}L${p(a0, 27)}Q${p(am, 31)} ${p(a1, 27)}Z`);
  }
  return out.join("");
})();

export function OrangeSlice({ uid, className, style }: DecorProps) {
  const g = `${uid}-or`;
  return (
    <svg viewBox="0 0 80 80" className={className} style={style} {...svgBase}>
      <defs>
        <radialGradient id={g} cx="50%" cy="50%" r="50%">
          <stop offset=".1" stopColor="#f2b25a" />
          <stop offset="1" stopColor="#d2661f" />
        </radialGradient>
      </defs>
      <circle cx="40" cy="40" r="37" fill="#b5541a" />
      <circle cx="40" cy="40" r="33.5" fill="#f3d39a" />
      <path d={ORANGE_SEGMENTS} fill={`url(#${g})`} opacity=".95" />
      <circle cx="40" cy="40" r="3" fill="#f6dfb0" />
      <path d="M17 24c6-8 15-12 24-12" stroke="#fff" strokeOpacity=".35" strokeWidth="2" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/* ------------------------------------------------------------- Canela --- */

export function CinnamonBundle({ uid, className, style }: DecorProps) {
  const g = `${uid}-cn`;
  const sticks = [
    { y: 18, len: 104 },
    { y: 30, len: 110 },
    { y: 42, len: 100 },
  ];
  return (
    <svg viewBox="0 0 130 64" className={className} style={style} {...svgBase}>
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a0603a" />
          <stop offset=".55" stopColor="#7a4122" />
          <stop offset="1" stopColor="#552a14" />
        </linearGradient>
      </defs>
      <g transform="rotate(-6 65 32)">
        {sticks.map(({ y, len }, i) => (
          <g key={i}>
            <rect x={14 + i * 3} y={y - 6} width={len} height="12" rx="6" fill={`url(#${g})`} />
            <path d={`M${20 + i * 3} ${y - 2}h${len - 16}`} stroke="#c98a5c" strokeOpacity=".45" strokeWidth="1.2" />
            {/* Ponta enrolada da casca. */}
            <ellipse cx={14 + i * 3 + len - 5} cy={y} rx="4.6" ry="6" fill="#5e3018" />
            <path
              d={`M${14 + i * 3 + len - 5} ${y - 3.6}a3 3.6 0 1 1-2.4 5.6`}
              stroke="#b9774c"
              strokeWidth="1.1"
              fill="none"
            />
          </g>
        ))}
        {/* Barbante vermelho-romã em volta, com laçinho. */}
        <path d="M62 8c-4 16-4 32 0 48M68 8c-4 16-4 32 0 48" stroke="#9e2b3a" strokeWidth="2.6" fill="none" />
        <path d="M65 9c-10-8-18-4-14 2s10 2 14-2c4 4 10 8 14 2s-4-10-14-2" stroke="#9e2b3a" strokeWidth="2.2" fill="none" />
      </g>
    </svg>
  );
}

/* ------------------------------------------------- Fita desfeita na mesa --- */

/**
 * A fita solta em curva sobre a mesa, com uma torção (onde aparece o avesso,
 * mais escuro) e as pontas cortadas em "V". Calculada como faixa de largura
 * variável ao longo de uma curva: onde a largura troca de sinal, a fita virou.
 */
const LOOSE_RIBBON = (() => {
  const N = 64;
  const W = 13;
  const pts = Array.from({ length: N + 1 }, (_, k) => {
    const t = k / N;
    const x = 12 + 196 * t;
    const y = 48 + 16 * Math.sin(Math.PI * 2 * (t * 0.95 + 0.08)) - 6 * t;
    // Uma torção perto de 60% do comprimento.
    const w = (W / 2) * Math.cos(Math.PI * Math.min(1, Math.max(0, (t - 0.5) / 0.22)));
    return { t, x, y, w };
  });
  const normal = (k: number) => {
    const a = pts[Math.max(0, k - 1)];
    const b = pts[Math.min(N, k + 1)];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { nx: -(b.y - a.y) / len, ny: (b.x - a.x) / len };
  };
  const runs: { d: string; back: boolean }[] = [];
  let run: number[] = [];
  const flush = () => {
    if (run.length < 2) return;
    const top = run.map((k) => {
      const { nx, ny } = normal(k);
      return `${r1(pts[k].x + nx * pts[k].w)} ${r1(pts[k].y + ny * pts[k].w)}`;
    });
    const bottom = run
      .slice()
      .reverse()
      .map((k) => {
        const { nx, ny } = normal(k);
        return `${r1(pts[k].x - nx * pts[k].w)} ${r1(pts[k].y - ny * pts[k].w)}`;
      });
    // Pontas em "V": o meio da extremidade recua para dentro da fita.
    const vcut = (k: number, dir: 1 | -1) => {
      const a = pts[k];
      const b = pts[k + dir];
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return `${r1(a.x + ((b.x - a.x) / len) * 7)} ${r1(a.y + ((b.y - a.y) / len) * 7)}`;
    };
    const first = run[0];
    const last = run[run.length - 1];
    const startV = first === 0 ? `L${vcut(0, 1)}` : "";
    const endV = last === N ? `L${vcut(N, -1)}` : "";
    runs.push({ d: `M${top.join("L")}${endV}L${bottom.join("L")}${startV}Z`, back: pts[run[1]].w < 0 });
  };
  for (let k = 0; k <= N; k++) {
    if (run.length && Math.sign(pts[k].w) !== Math.sign(pts[run[run.length - 1]].w) && pts[k].w !== 0) {
      run.push(k);
      flush();
      run = [k];
    } else run.push(k);
  }
  flush();
  return runs;
})();

export function LooseRibbon({ uid, className, style }: DecorProps) {
  const g = `${uid}-lr`;
  const blur = `${uid}-lrb`;
  return (
    <svg viewBox="0 0 220 90" className={className} style={style} {...svgBase}>
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d9606f" />
          <stop offset=".45" stopColor="#b8394b" />
          <stop offset="1" stopColor="#7d1f2c" />
        </linearGradient>
        <filter id={blur} x="-10%" y="-30%" width="120%" height="160%">
          <feGaussianBlur stdDeviation="2" />
        </filter>
      </defs>
      <g filter={`url(#${blur})`} opacity=".25" transform="translate(2 4)">
        {LOOSE_RIBBON.map((r, i) => (
          <path key={i} d={r.d} fill="#3a1408" />
        ))}
      </g>
      {LOOSE_RIBBON.map((r, i) => (
        <path key={i} d={r.d} fill={r.back ? "#6e1a26" : `url(#${g})`} />
      ))}
    </svg>
  );
}

/* ---------------------------------------------------- Bolinha dourada --- */

export function GoldBauble({ uid, className, style }: DecorProps) {
  const g = `${uid}-gb`;
  return (
    <svg viewBox="0 0 60 70" className={className} style={style} {...svgBase}>
      <defs>
        <radialGradient id={g} cx="36%" cy="40%" r="70%">
          <stop offset="0" stopColor="#fbeac0" />
          <stop offset=".35" stopColor="#d9b066" />
          <stop offset=".8" stopColor="#a87a32" />
          <stop offset="1" stopColor="#6e4c1c" />
        </radialGradient>
      </defs>
      <ellipse cx="32" cy="66" rx="20" ry="3.4" fill="#3a2010" opacity=".2" />
      <path d="M30 4a4 4 0 1 1 0 .1" stroke="#a87a32" strokeWidth="1.6" fill="none" />
      <rect x="24" y="9" width="12" height="7" rx="1.6" fill="#b48a42" />
      <path d="M25 11h10M25 13.5h10" stroke="#6e4c1c" strokeOpacity=".4" strokeWidth=".8" />
      <circle cx="30" cy="40" r="25" fill={`url(#${g})`} />
      <path d="M8 36c14 6 30 6 44 0" stroke="#9e2b3a" strokeOpacity=".55" strokeWidth="2.2" fill="none" />
      <ellipse cx="21" cy="30" rx="6" ry="4" fill="#fff" opacity=".55" transform="rotate(-30 21 30)" />
    </svg>
  );
}

/* ------------------------------------------ Estrela de papel pendurada --- */

/** Estrela de papel num fio, pendurada do alto da cena. `drop` = comprimento do fio (0–100). */
export function HangingStar({
  colors,
  drop,
  className,
  style,
}: {
  colors: [string, string];
  drop: number;
  className?: string;
  style?: CSSProperties;
}) {
  const h = drop + 40;
  return (
    <svg viewBox={`0 0 40 ${h}`} className={className} style={style} {...svgBase}>
      <path d={`M20 0V${drop + 4}`} stroke="#8a6a44" strokeWidth=".9" />
      <g transform={`translate(0 ${drop}) scale(.4)`}>
        <path d={STAR_FACETS.light} fill={colors[0]} />
        <path d={STAR_FACETS.dark} fill={colors[1]} />
        <path d={STAR_FACETS.outline} fill="none" stroke="#3a1a10" strokeOpacity=".16" strokeWidth="2.4" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/** Cores das estrelas de papel (cena e efeito): romã, ouro, pinho e papel creme. */
export const STAR_COLORS: [string, string][] = [
  ["#c4485a", "#8a2534"],
  ["#ecd08e", "#c0954a"],
  ["#5a9470", "#2f5e45"],
  ["#fbf3e3", "#dcc6a0"],
];
