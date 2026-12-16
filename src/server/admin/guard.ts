import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getAdminConfig, isSecureCookieEnv } from "@/server/admin/config";
import {
  readSessionTokenFromHeader,
  sessionCookieName,
  validateAdminSession,
  type AdminSessionInfo,
} from "@/server/admin/session";
import { ApiError } from "@/server/errors";

/**
 * Autorização administrativa no servidor — o único ponto que decide quem
 * entra. Toda página de `/admin` (exceto o login) chama `requireAdminPage()`
 * e todo Route Handler de `/api/admin` (exceto o próprio login) chama
 * `requireAdminApi()`; `adminWiring.test.ts` falha se alguma esquecer.
 *
 * Não fica no layout de propósito: layouts não re-renderizam a cada
 * navegação (guia de autenticação do Next 16), então a checagem precisa
 * estar em cada página e perto dos dados.
 */

export const ADMIN_LOGIN_PATH = "/admin/login";

/** Sessão do cookie da requisição atual (Server Component), ou `null`. */
export async function getAdminSessionFromCookies(): Promise<AdminSessionInfo | null> {
  // Lê o cookie antes de tudo: além de ser o dado necessário, marca a
  // renderização como dinâmica mesmo quando o admin não está configurado.
  const token = (await cookies()).get(sessionCookieName(isSecureCookieEnv()))?.value;
  const config = getAdminConfig();
  if (!config) return null;
  return validateAdminSession(token, config);
}

/** Para páginas: sem sessão válida, redireciona ao login (nada é renderizado). */
export async function requireAdminPage(): Promise<AdminSessionInfo> {
  const session = await getAdminSessionFromCookies();
  if (!session) redirect(ADMIN_LOGIN_PATH);
  return session;
}

/** Para Route Handlers: sem sessão válida, 401 sem nenhum dado. */
export async function requireAdminApi(req: Request): Promise<AdminSessionInfo> {
  const config = getAdminConfig();
  if (!config) throw new ApiError("unauthorized", "Sessão administrativa inválida ou expirada.");
  const token = readSessionTokenFromHeader(req.headers.get("cookie"), isSecureCookieEnv());
  const session = await validateAdminSession(token, config);
  if (!session) throw new ApiError("unauthorized", "Sessão administrativa inválida ou expirada.");
  return session;
}
