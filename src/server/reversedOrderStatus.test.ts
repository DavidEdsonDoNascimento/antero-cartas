/**
 * Regra de acesso após reversão de pagamento (task 014, seção 1): o link só
 * é revogado quando há pagamento revertido e NENHUM pedido PAID restante.
 *
 * Banco falso: roda sempre, sem Postgres. O fluxo completo (webhook, estorno
 * real e `/c/` + `/presente/`) está em `publicCartAccess.integration.test.ts`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { order: { findMany } } }));

const { reversedStatusFrom, findReversedOrderStatus } = await import("@/server/cartService");

describe("reversedStatusFrom", () => {
  it.each([
    ["sem nenhum pedido pós-aprovação (demonstração/seed)", [], null],
    ["um pedido PAID", ["PAID"], null],
    ["PAID + REFUNDED", ["PAID", "REFUNDED"], null],
    ["REFUNDED + PAID (qualquer ordem)", ["REFUNDED", "PAID"], null],
    ["dois PAID, um estornado", ["PAID", "REFUNDED", "PAID"], null],
    ["PAID + CHARGED_BACK", ["CHARGED_BACK", "PAID"], null],
    ["único pedido estornado", ["REFUNDED"], "REFUNDED"],
    ["único pedido contestado", ["CHARGED_BACK"], "CHARGED_BACK"],
    ["todos revertidos: estorno + estorno", ["REFUNDED", "REFUNDED"], "REFUNDED"],
    ["todos revertidos: estorno + contestação", ["REFUNDED", "CHARGED_BACK"], "CHARGED_BACK"],
    ["status fora da regra são ignorados", ["PENDING", "FAILED", "EXPIRED", "CANCELLED"], null],
    ["tentativas recusadas ao lado de um estorno", ["FAILED", "PENDING", "REFUNDED"], "REFUNDED"],
    ["tentativas pendentes ao lado de um PAID", ["PENDING", "PAID", "FAILED"], null],
  ] as const)("%s", (_label, statuses, expected) => {
    expect(reversedStatusFrom(statuses)).toBe(expected);
  });

  it("não depende da ordem dos pedidos", () => {
    const statuses = ["PAID", "REFUNDED", "CHARGED_BACK", "PAID"];
    for (let i = 0; i < statuses.length; i++) {
      const rotated = [...statuses.slice(i), ...statuses.slice(0, i)];
      expect(reversedStatusFrom(rotated)).toBeNull();
      expect(reversedStatusFrom([...rotated].reverse())).toBeNull();
    }
  });
});

describe("findReversedOrderStatus", () => {
  beforeEach(() => findMany.mockReset());

  it("consulta só os pedidos da carta nos três estados e não depende de ordenação", async () => {
    findMany.mockResolvedValue([]);
    await findReversedOrderStatus("cart_1");

    const args = findMany.mock.calls[0][0];
    expect(args.where).toEqual({
      cartId: "cart_1",
      status: { in: ["PAID", "REFUNDED", "CHARGED_BACK"] },
    });
    expect(args).not.toHaveProperty("orderBy");
  });

  it("mantém o acesso (null) com PAID + REFUNDED, em qualquer ordem de retorno", async () => {
    findMany.mockResolvedValue([{ status: "REFUNDED" }, { status: "PAID" }]);
    expect(await findReversedOrderStatus("cart_1")).toBeNull();
    findMany.mockResolvedValue([{ status: "PAID" }, { status: "REFUNDED" }]);
    expect(await findReversedOrderStatus("cart_1")).toBeNull();
  });

  it("revoga quando só restam pedidos revertidos", async () => {
    findMany.mockResolvedValue([{ status: "REFUNDED" }]);
    expect(await findReversedOrderStatus("cart_1")).toBe("REFUNDED");
    findMany.mockResolvedValue([{ status: "CHARGED_BACK" }]);
    expect(await findReversedOrderStatus("cart_1")).toBe("CHARGED_BACK");
  });
});
