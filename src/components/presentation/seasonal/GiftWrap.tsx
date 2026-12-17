/**
 * Embrulho do envelope do tema Natal "Laço de Presente" (D81): fita de cetim
 * em cruz, laço cujo nó é o próprio lacre "A", pontas soltas e a etiqueta com
 * o nome de quem recebe.
 *
 * Entra pelo `dressing` do `Envelope` (acima da aba, abaixo do lacre, sem
 * toque). Coordenadas no mesmo espaço do envelope (560 × 336, nó no vértice da
 * aba: 280, 186). Cada parte que se move na abertura é uma camada própria
 * (`ps-xm-*`), para o CSS animar só `transform` e `opacity` de cada uma; a
 * coreografia está em `presentation.css` (seção "Natal").
 *
 * Decorativo: o nome escrito na etiqueta é repetido em texto acessível pelo
 * palco (`h1` e rótulo do botão), como o "Para Ana" dos outros envelopes.
 */
import type { CSSProperties } from "react";

const VB = "0 0 560 336";

/** Faixa de cetim: escuro nas bordas, brilho fora do centro (luz vindo de cima). */
function SatinStops() {
  return (
    <>
      <stop offset="0" stopColor="#5e1520" />
      <stop offset=".1" stopColor="#8a2534" />
      <stop offset=".34" stopColor="#b8394b" />
      <stop offset=".46" stopColor="#e6828d" />
      <stop offset=".56" stopColor="#bf4152" />
      <stop offset=".86" stopColor="#8a2534" />
      <stop offset="1" stopColor="#5a121d" />
    </>
  );
}

type Arm = "l" | "r" | "t" | "b";

/** Geometria de cada braço da fita: retângulo, sombra e a ponta que dobra na borda do envelope. */
const ARMS: Record<Arm, { x: number; y: number; w: number; h: number; vertical: boolean; endAt: "start" | "end" }> = {
  l: { x: 0, y: 165, w: 280, h: 42, vertical: false, endAt: "start" },
  r: { x: 280, y: 165, w: 280, h: 42, vertical: false, endAt: "end" },
  t: { x: 259, y: 0, w: 42, h: 186, vertical: true, endAt: "start" },
  b: { x: 259, y: 186, w: 42, h: 150, vertical: true, endAt: "end" },
};

function Band({ arm, uid }: { arm: Arm; uid: string }) {
  const { x, y, w, h, vertical, endAt } = ARMS[arm];
  const satin = `${uid}-sat-${arm}`;
  const fold = `${uid}-fold-${arm}`;
  const blur = `${uid}-bl-${arm}`;
  // A ponta que some atrás da borda do envelope escurece (a fita dá a volta).
  const foldLen = 16;
  const fx = vertical ? x : endAt === "start" ? x : x + w - foldLen;
  const fy = vertical ? (endAt === "start" ? y : y + h - foldLen) : y;
  const fw = vertical ? w : foldLen;
  const fh = vertical ? foldLen : h;
  return (
    <svg className={`ps-xm-piece ps-xm-band ps-xm-band--${arm}`} viewBox={VB} focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id={satin} x1="0" y1="0" x2={vertical ? 1 : 0} y2={vertical ? 0 : 1}>
          <SatinStops />
        </linearGradient>
        <linearGradient
          id={fold}
          x1={vertical ? 0 : endAt === "start" ? 0 : 1}
          y1={vertical ? (endAt === "start" ? 0 : 1) : 0}
          x2={vertical ? 0 : endAt === "start" ? 1 : 0}
          y2={vertical ? (endAt === "start" ? 1 : 0) : 0}
        >
          <stop offset="0" stopColor="#2a0710" stopOpacity=".55" />
          <stop offset="1" stopColor="#2a0710" stopOpacity="0" />
        </linearGradient>
        <filter id={blur} x="-20%" y="-40%" width="140%" height="180%">
          <feGaussianBlur stdDeviation="2.6" />
        </filter>
      </defs>
      {/* Sombra da fita no papel: a fita está apertada contra o envelope. */}
      <rect x={x + (vertical ? 2 : 0)} y={y + 3} width={w} height={h} fill="#3a1408" opacity=".3" filter={`url(#${blur})`} />
      <rect x={x} y={y} width={w} height={h} fill={`url(#${satin})`} />
      {/* Ourela: dois fios claros perto das bordas, como no cetim de verdade. */}
      {vertical ? (
        <path d={`M${x + 2.4} ${y}V${y + h}M${x + w - 2.4} ${y}V${y + h}`} stroke="#f2a3ad" strokeOpacity=".5" strokeWidth="1.1" />
      ) : (
        <path d={`M${x} ${y + 2.4}H${x + w}M${x} ${y + h - 2.4}H${x + w}`} stroke="#f2a3ad" strokeOpacity=".5" strokeWidth="1.1" />
      )}
      <rect x={fx} y={fy} width={fw} height={fh} fill={`url(#${fold})`} />
    </svg>
  );
}

/** Ponta solta da fita, com o corte em "V". */
const TAILS = {
  l: {
    d: "M262 190C250 226 232 266 212 302L234 299L246 318C264 280 282 238 294 196Z",
    grad: { x1: 235, y1: 243, x2: 269, y2: 257 },
  },
  r: {
    d: "M298 190C310 228 330 270 350 310L328 307L318 326C300 286 282 242 266 196Z",
    grad: { x1: 325, y1: 247, x2: 291, y2: 261 },
  },
} as const;

function Tail({ side, uid }: { side: "l" | "r"; uid: string }) {
  const { d, grad } = TAILS[side];
  const g = `${uid}-tail-${side}`;
  const shade = `${uid}-tsh-${side}`;
  const blur = `${uid}-tbl-${side}`;
  return (
    <svg className={`ps-xm-piece ps-xm-tail ps-xm-tail--${side}`} viewBox={VB} focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id={g} gradientUnits="userSpaceOnUse" {...grad}>
          <SatinStops />
        </linearGradient>
        {/* Perto do nó a ponta fica na sombra do laço. */}
        <linearGradient id={shade} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a0710" stopOpacity=".5" />
          <stop offset=".35" stopColor="#2a0710" stopOpacity="0" />
        </linearGradient>
        <filter id={blur} x="-30%" y="-20%" width="160%" height="140%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>
      <path d={d} fill="#3a1408" opacity=".28" filter={`url(#${blur})`} transform="translate(3 5)" />
      <path d={d} fill={`url(#${g})`} />
      <path d={d} fill={`url(#${shade})`} />
    </svg>
  );
}

/** Alça do laço (a direita é o espelho da esquerda, um pouco girada: laço feito à mão). */
const LOOP = "M280 186C246 150 192 116 158 132C130 146 140 192 176 203C210 213 248 201 280 186Z";
const LOOP_INSIDE = "M271 184C244 160 205 145 183 154C167 162 170 183 189 190C215 196 246 192 271 184Z";

function Loop({ side, uid }: { side: "l" | "r"; uid: string }) {
  const g = `${uid}-loop-${side}`;
  const blur = `${uid}-lbl-${side}`;
  const mirror = side === "r" ? "matrix(-1 0 0 1 560 0) rotate(-5 280 186)" : "rotate(2 280 186)";
  return (
    <svg className={`ps-xm-piece ps-xm-loop ps-xm-loop--${side}`} viewBox={VB} focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2=".25" y2="1">
          <stop offset="0" stopColor="#de6a78" />
          <stop offset=".35" stopColor="#b8394b" />
          <stop offset=".75" stopColor="#8a2534" />
          <stop offset="1" stopColor="#5e1520" />
        </linearGradient>
        <filter id={blur} x="-20%" y="-20%" width="140%" height="150%">
          <feGaussianBlur stdDeviation="3.4" />
        </filter>
      </defs>
      <g transform={mirror}>
        <path d={LOOP} fill="#3a1408" opacity=".3" filter={`url(#${blur})`} transform="translate(2 6)" />
        <path d={LOOP} fill={`url(#${g})`} />
        {/* O avesso da alça, visto pela abertura: dá o volume. */}
        <path d={LOOP_INSIDE} fill="#4a0f19" opacity=".55" />
        <path d="M262 171C236 149 196 132 170 141" stroke="#f6b0b9" strokeOpacity=".6" strokeWidth="3" strokeLinecap="round" fill="none" />
        <path d="M268 177C274 182 274 190 268 196" stroke="#4a0f19" strokeOpacity=".5" strokeWidth="2" fill="none" />
      </g>
    </svg>
  );
}

/** Barbante do nó até o furo da etiqueta (fica parado: o furo é o eixo do balanço). */
function Twine() {
  const d = "M298 204C322 236 350 258 385 266";
  return (
    <svg className="ps-xm-piece ps-xm-twine" viewBox={VB} focusable="false" aria-hidden="true">
      <path d={d} stroke="#7d1f2c" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      <path d={d} stroke="#f3e3c8" strokeWidth="1.2" strokeDasharray="3 4" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/** Tamanho do texto da etiqueta pelo comprimento do nome (nunca corta o nome). */
export function tagTextSize(label: string): "m" | "s" | "xs" | "xxs" {
  const n = [...label.trim()].length;
  if (n <= 12) return "m";
  if (n <= 20) return "s";
  if (n <= 32) return "xs";
  return "xxs";
}

function Tag({ label, uid }: { label: string; uid: string }) {
  const g = `${uid}-tag`;
  return (
    <div className="ps-xm-tag" data-size={tagTextSize(label)}>
      <svg className="ps-xm-tag__card" viewBox="0 0 170 80" focusable="false" aria-hidden="true">
        <defs>
          <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fbf3e3" />
            <stop offset="1" stopColor="#ecdcbf" />
          </linearGradient>
        </defs>
        <path d="M16 1H165a4 4 0 0 1 4 4V75a4 4 0 0 1-4 4H16L1 65V15Z" fill={`url(#${g})`} stroke="#b9956a" strokeWidth="1.2" />
        <rect x="26" y="7" width="137" height="66" rx="3" fill="none" stroke="#9e2b3a" strokeOpacity=".45" strokeWidth="1" />
        <circle cx="14" cy="40" r="6.2" fill="none" stroke="#b99161" strokeWidth="2.6" />
        <circle cx="14" cy="40" r="4.4" fill="#a57c4f" />
      </svg>
      <span className="ps-xm-tag__text">{label}</span>
    </div>
  );
}

/**
 * O embrulho inteiro. `label` é o "Para Ana" que nos outros estilos fica
 * escrito no envelope: aqui ele vai para a etiqueta.
 */
export function GiftWrap({ uid, label, style }: { uid: string; label: string; style?: CSSProperties }) {
  return (
    <div className="ps-xm-wrap" style={style}>
      {/* Recortada no envelope: ao soltar, cada braço da fita escorrega para fora
          pela borda, como se fosse puxado por trás. */}
      <div className="ps-xm-bands">
        <Band arm="t" uid={uid} />
        <Band arm="b" uid={uid} />
        <Band arm="l" uid={uid} />
        <Band arm="r" uid={uid} />
        <div className="ps-xm-sheen" />
      </div>
      <Tail side="l" uid={uid} />
      <Tail side="r" uid={uid} />
      <Loop side="l" uid={uid} />
      <Loop side="r" uid={uid} />
      <Twine />
      <Tag label={label} uid={uid} />
    </div>
  );
}
