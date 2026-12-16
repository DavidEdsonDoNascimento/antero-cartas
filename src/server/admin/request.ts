import { isIP } from "node:net";
import { site } from "@/config/site";
import { ApiError } from "@/server/errors";

/**
 * Proteção das mutações administrativas contra CSRF e origens indevidas.
 * Route Handlers não têm a checagem de origem que o Next aplica às Server
 * Actions, então ela é feita aqui, em camadas:
 *
 * 1. `Origin` obrigatório e igual à origem do site (navegadores sempre o
 *    enviam em POST/DELETE, inclusive do mesmo site);
 * 2. `Sec-Fetch-Site`, quando presente, precisa ser `same-origin`;
 * 3. corpo só em JSON (`Content-Type: application/json`): um formulário de
 *    outro site não consegue produzir isso sem uma pré-verificação CORS, que
 *    o servidor não autoriza;
 * 4. o cookie de sessão é `SameSite=Strict`.
 */

function allowedOrigins(req: Request): Set<string> {
  const origins = new Set<string>();
  try {
    origins.add(new URL(site.url).origin);
  } catch {
    // site.url inválida já é barrada em produção (src/config/site.ts).
  }
  try {
    origins.add(new URL(req.url).origin);
  } catch {
    // URL relativa não acontece em Route Handler; nada a acrescentar.
  }
  return origins;
}

export function assertSameOriginMutation(req: Request, options: { json?: boolean } = {}): void {
  const origin = req.headers.get("origin");
  if (!origin || !allowedOrigins(req).has(origin)) {
    throw new ApiError("forbidden", "Origem da requisição não permitida.");
  }
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") {
    throw new ApiError("forbidden", "Origem da requisição não permitida.");
  }
  if (options.json) {
    const contentType = req.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("application/json")) {
      throw new ApiError("invalid", "Formato de requisição inválido.");
    }
  }
}

/**
 * IP do cliente para agrupar tentativas de login.
 *
 * Usa só o ÚLTIMO endereço de `X-Forwarded-For`. Em produção ele é o que o
 * Traefik do Coolify acrescenta: o endereço de quem abriu a conexão TCP com
 * ele (não há CDN na frente — o DNS da Cloudflare está em "DNS only"). Os
 * itens anteriores vêm do cliente e são ignorados, porque qualquer um pode
 * escrevê-los. Sem proxy (`next dev`), o próprio Next preenche o cabeçalho com
 * o endereço do socket quando ele não vem.
 *
 * `X-Real-IP` não é usado: sem proxy na frente, ele seria escrito pelo cliente.
 *
 * Premissa: o contêiner só é alcançável pelo Traefik (sem porta publicada no
 * host). Se houver um proxy/CDN a mais na frente, todos caem na mesma chave —
 * o efeito é bloquear mais cedo, nunca permitir mais tentativas.
 */
export function clientIpFromRequest(req: Request): string | null {
  const forwarded = req.headers.get("x-forwarded-for");
  const last = forwarded?.split(",").map((part) => part.trim()).filter(Boolean).pop();
  return last ? normalizeClientIp(last) : null;
}

/**
 * Forma canônica do IP para a chave de tentativas:
 * - IPv4 como está; IPv4 mapeado em IPv6 (`::ffff:1.2.3.4`) vira IPv4;
 * - IPv6 reduzido ao prefixo /64 — uma única conexão doméstica recebe um /64
 *   inteiro, e contar por endereço deixaria trocar de IP a cada tentativa;
 * - qualquer outra coisa (lixo, porta, colchetes) vira `null`.
 */
export function normalizeClientIp(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (isIP(value) === 4) return value;
  if (isIP(value) !== 6) return null;

  const mapped = value.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped && isIP(mapped[1]) === 4) return mapped[1];

  const [head, tail = ""] = value.includes("::") ? value.split("::") : [value, ""];
  const headParts = head ? head.split(":") : [];
  const tailParts = tail ? tail.split(":") : [];
  const missing = 8 - headParts.length - tailParts.length;
  const groups = [...headParts, ...Array<string>(Math.max(0, missing)).fill("0"), ...tailParts];
  return `${groups
    .slice(0, 4)
    .map((g) => (parseInt(g, 16) || 0).toString(16))
    .join(":")}::/64`;
}
