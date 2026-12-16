import { assertNotInMaintenance } from "@/server/maintenance";
import { jsonError } from "@/server/errors";
import { isSecureCookieEnv } from "@/server/admin/config";
import { requireAdminApi } from "@/server/admin/guard";
import { revokeAllAdminSessionsAudited } from "@/server/admin/login";
import { assertSameOriginMutation } from "@/server/admin/request";
import { buildClearedSessionCookie } from "@/server/admin/session";

export const dynamic = "force-dynamic";

/**
 * Encerra TODAS as sessões administrativas abertas, inclusive a atual (ex.:
 * login feito num computador de terceiros). O cookie desta também é apagado.
 */
export async function DELETE(req: Request): Promise<Response> {
  try {
    assertNotInMaintenance();
    assertSameOriginMutation(req);
    const session = await requireAdminApi(req);
    const revoked = await revokeAllAdminSessionsAudited(session.id);

    const res = Response.json({ ok: true, revoked });
    res.headers.set("set-cookie", buildClearedSessionCookie(isSecureCookieEnv()));
    res.headers.set("cache-control", "no-store");
    return res;
  } catch (err) {
    const res = jsonError(err);
    res.headers.set("cache-control", "no-store");
    return res;
  }
}
