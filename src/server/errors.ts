/**
 * Erros de API com código estável e status HTTP. As rotas convertem em
 * respostas JSON consistentes, sem vazar detalhes internos.
 */
export type ApiErrorCode =
  | "invalid"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "price_changed"
  | "forbidden_state"
  | "limit_reached"
  | "pending_payment_incomplete"
  | "mock_disabled"
  | "rate_limited"
  | "maintenance"
  | "admin_disabled"
  | "server";

const STATUS: Record<ApiErrorCode, number> = {
  invalid: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  /** O preço mudou depois que o cliente o viu (docs/0013): a tela recarrega o valor. */
  price_changed: 409,
  forbidden_state: 409,
  limit_reached: 409,
  pending_payment_incomplete: 422,
  mock_disabled: 403,
  rate_limited: 429,
  maintenance: 503,
  admin_disabled: 503,
  server: 500,
};

/**
 * `Retry-After` (segundos) dos códigos temporários. Hoje só a manutenção
 * (src/server/maintenance.ts): diz ao navegador e ao Mercado Pago que vale
 * tentar de novo, em vez de tratar a falha como definitiva.
 */
export const RETRY_AFTER_SECONDS: Partial<Record<ApiErrorCode, number>> = {
  maintenance: 120,
};

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  constructor(code: ApiErrorCode, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = STATUS[code];
  }
}

export function jsonError(err: unknown): Response {
  if (err instanceof ApiError) {
    // Erro esperado do domínio: código e mensagem já foram escritos para
    // serem lidos pelo usuário. Não é ruído de servidor, então não loga.
    const retryAfter = RETRY_AFTER_SECONDS[err.code];
    return Response.json(
      { error: { code: err.code, message: err.message } },
      {
        status: err.status,
        ...(retryAfter
          ? { headers: { "retry-after": String(retryAfter), "cache-control": "no-store" } }
          : {}),
      },
    );
  }

  // Erro não previsto: a resposta pública é deliberadamente opaca (nunca
  // expõe stack, corpo de resposta de fornecedor, credencial ou detalhe
  // interno), mas engolir a exceção também no servidor deixaria qualquer
  // falha real invisível — foi o que aconteceu com uma recusa do Mercado
  // Pago na criação de Pix, que virou "Erro interno" sem rastro nenhum no
  // terminal. Registrar aqui é o único ponto por onde toda rota passa.
  console.error("[api] erro não tratado", err);

  return Response.json(
    { error: { code: "server", message: "Erro interno. Tente novamente." } },
    { status: 500 },
  );
}

export function jsonOk(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}
