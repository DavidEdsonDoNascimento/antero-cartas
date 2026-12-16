import { assertNotInMaintenance } from "@/server/maintenance";
import { ApiError, jsonError } from "@/server/errors";
import { adminLoginSchema } from "@/server/schemas";
import { isSecureCookieEnv } from "@/server/admin/config";
import { requireAdminApi } from "@/server/admin/guard";
import { loginAdmin, logoutAdmin } from "@/server/admin/login";
import { assertSameOriginMutation, clientIpFromRequest } from "@/server/admin/request";
import { buildClearedSessionCookie, buildSessionCookie } from "@/server/admin/session";

export const dynamic = "force-dynamic";

/** Respostas do painel nunca vão para cache nenhum. */
function noStore(res: Response): Response {
  res.headers.set("cache-control", "no-store");
  return res;
}

/**
 * Login administrativo (senha + TOTP). A resposta nunca diz qual fator
 * falhou, e o token só sai no cabeçalho `Set-Cookie` (HttpOnly) — nunca no
 * corpo. Única rota de `/api/admin` que não exige sessão.
 */
export async function POST(req: Request): Promise<Response> {
  try {
    assertNotInMaintenance();
    assertSameOriginMutation(req, { json: true });

    const parsed = adminLoginSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      throw new ApiError("invalid", "Informe a senha e o código de 6 dígitos do aplicativo.");
    }

    const now = new Date();
    const result = await loginAdmin(
      { password: parsed.data.password, code: parsed.data.code, ip: clientIpFromRequest(req) },
      now,
    );
    if (!result.ok) {
      if (result.reason === "unconfigured") {
        throw new ApiError("admin_disabled", "Acesso administrativo indisponível.");
      }
      if (result.reason === "blocked") {
        throw new ApiError("rate_limited", "Muitas tentativas. Aguarde alguns minutos e tente de novo.");
      }
      throw new ApiError("unauthorized", "Senha ou código inválidos.");
    }

    const res = Response.json({ ok: true });
    res.headers.set("set-cookie", buildSessionCookie(result.token, result.expiresAt, isSecureCookieEnv(), now));
    return noStore(res);
  } catch (err) {
    return noStore(jsonError(err));
  }
}

/** Logout: revoga a sessão atual no banco e apaga o cookie. */
export async function DELETE(req: Request): Promise<Response> {
  try {
    assertNotInMaintenance();
    assertSameOriginMutation(req);
    const session = await requireAdminApi(req);
    await logoutAdmin(session.id);

    const res = Response.json({ ok: true });
    res.headers.set("set-cookie", buildClearedSessionCookie(isSecureCookieEnv()));
    return noStore(res);
  } catch (err) {
    return noStore(jsonError(err));
  }
}
