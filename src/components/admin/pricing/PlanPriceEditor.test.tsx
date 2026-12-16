// @vitest-environment jsdom
/** Editor de preço do painel: validação local, confirmação na tela e respostas do servidor. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));

const { PlanPriceEditor } = await import("./PlanPriceEditor");

let container: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn();
const text = () => (container.textContent ?? "").replace(/ /g, " ");

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  container = document.createElement("div");
  document.body.appendChild(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

async function render(props: Partial<Parameters<typeof PlanPriceEditor>[0]> = {}) {
  await act(async () => {
    root = createRoot(container);
    root.render(
      <PlanPriceEditor planType="LIMITED" planName="Essencial" currentCents={1890} version={3} source="database" {...props} />,
    );
  });
}

function type(value: string) {
  const input = container.querySelector<HTMLInputElement>("input")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label)!;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("PlanPriceEditor", () => {
  it("pede confirmação com o valor atual e o novo antes de salvar", async () => {
    await render();
    await act(async () => type("24,90"));
    await act(async () => button("Salvar alteração").click());
    expect(text()).toContain("Alterar o preço do plano Essencial de R$ 18,90 para R$ 24,90?");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("confirmar envia só plano, centavos e a versão vista; mostra sucesso e recarrega a página", async () => {
    fetchMock.mockResolvedValue(json(201, { ok: true }));
    await render();
    await act(async () => type("24,90"));
    await act(async () => button("Salvar alteração").click());
    await act(async () => button("Confirmar").click());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/admin/plan-prices");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "content-type": "application/json" });
    expect(JSON.parse(init.body)).toEqual({ planType: "LIMITED", amountCents: 2490, expectedVersion: 3 });
    expect(text()).toContain("Preço do plano Essencial salvo: R$ 24,90");
    expect(refresh).toHaveBeenCalled();
  });

  it("cancelar volta ao campo sem enviar nada", async () => {
    await render();
    await act(async () => type("24,90"));
    await act(async () => button("Salvar alteração").click());
    await act(async () => button("Cancelar").click());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.querySelector("input")).not.toBeNull();
  });

  it.each([
    ["texto", "abc", "Informe o valor em reais"],
    ["três casas", "24,905", "Informe o valor em reais"],
    ["zero", "0", "entre"],
    ["acima do teto", "999,00", "entre"],
    ["igual ao atual", "18,90", "igual ao preço atual"],
  ])("recusa %s sem chegar à confirmação", async (_label, value, message) => {
    await render();
    await act(async () => type(value));
    await act(async () => button("Salvar alteração").click());
    expect(text()).toContain(message);
    expect(text()).not.toContain("Alterar o preço");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("preço ainda da configuração: permite registrar o mesmo valor no painel", async () => {
    await render({ source: "config", version: 0 });
    await act(async () => type("18,90"));
    await act(async () => button("Salvar alteração").click());
    expect(text()).toContain("Registrar no painel o preço atual do plano Essencial (R$ 18,90)?");
  });

  it("409 (alterado em outra aba): mostra a mensagem do servidor e recarrega os valores", async () => {
    fetchMock.mockResolvedValue(json(409, { error: { code: "conflict", message: "Alterado em outra aba ou sessão." } }));
    await render();
    await act(async () => type("24,90"));
    await act(async () => button("Salvar alteração").click());
    await act(async () => button("Confirmar").click());
    expect(text()).toContain("Alterado em outra aba ou sessão.");
    expect(refresh).toHaveBeenCalled();
  });

  it("401 (sessão expirada): volta ao login", async () => {
    fetchMock.mockResolvedValue(json(401, { error: { code: "unauthorized", message: "x" } }));
    await render();
    await act(async () => type("24,90"));
    await act(async () => button("Salvar alteração").click());
    await act(async () => button("Confirmar").click());
    expect(replace).toHaveBeenCalledWith("/admin/login");
  });

  it("duplo clique em Confirmar envia uma única requisição", async () => {
    let resolveFetch: (r: Response) => void = () => {};
    fetchMock.mockReturnValue(new Promise<Response>((r) => (resolveFetch = r)));
    await render();
    await act(async () => type("24,90"));
    await act(async () => button("Salvar alteração").click());
    await act(async () => {
      button("Confirmar").click();
      button("Salvando…")?.click();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => resolveFetch(json(201, { ok: true })));
  });
});
