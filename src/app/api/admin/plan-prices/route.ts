import { assertNotInMaintenance } from "@/server/maintenance";
import { ApiError, jsonError } from "@/server/errors";
import { requireAdminApi } from "@/server/admin/guard";
import { assertSameOriginMutation } from "@/server/admin/request";
import { changePlanPrice } from "@/server/admin/planPrices";
import { adminPlanPriceChangeSchema } from "@/server/schemas";

export const dynamic = "force-dynamic";

/**
 * Altera o preço de UM plano (docs/0013). Exige sessão administrativa e a
 * proteção de origem/CSRF das mutações do painel; o corpo é JSON estrito
 * (`planType`, `amountCents`, `expectedVersion`) e o serviço revalida limites
 * e precisão. Cria uma versão nova em `PlanPrice` e a auditoria na mesma
 * transação; pedidos existentes não mudam.
 */
export async function POST(req: Request): Promise<Response> {
  try {
    assertNotInMaintenance();
    assertSameOriginMutation(req, { json: true });
    const session = await requireAdminApi(req);

    const raw = await req.json().catch(() => {
      throw new ApiError("invalid", "Corpo da requisição inválido.");
    });
    const parsed = adminPlanPriceChangeSchema.safeParse(raw);
    if (!parsed.success) throw new ApiError("invalid", "Dados inválidos para alterar o preço.");

    const result = await changePlanPrice({ ...parsed.data, sessionId: session.id });
    const res = Response.json(
      {
        ok: true,
        alreadyApplied: result.kind === "already_applied",
        price: {
          planType: result.current.planType,
          amountCents: result.current.amountCents,
          version: result.current.version,
        },
      },
      { status: result.kind === "created" ? 201 : 200 },
    );
    res.headers.set("cache-control", "no-store");
    return res;
  } catch (err) {
    const res = jsonError(err);
    res.headers.set("cache-control", "no-store");
    return res;
  }
}
