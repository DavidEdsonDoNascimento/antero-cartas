/**
 * Testes de INTEGRAÇÃO (banco real) da regra "estilo `ready: false` não pode
 * ser escolhido" (D81, fundação dos temas comemorativos).
 *
 *   RUN_DB_TESTS=true pnpm test        (ou pnpm test:integration:pg17)
 *
 * Cobre, contra o PostgreSQL:
 * 1. criação e autosave recusam o estilo em preparação (Ano-Novo) e não gravam nada;
 * 2. os cinco estilos publicados continuam sendo gravados e lidos como antes;
 * 3. o Natal (liberado) é criado, trocado, salvo e relido com o efeito padrão;
 * 4. uma linha que já tem um estilo em preparação (só possível por fora da API)
 *    continua editável sem trocar de estilo, e abre pelo renderizador novo.
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { resolveExperience } from "@/content/presentation/presets";

const RUN = process.env.RUN_DB_TESTS === "true" && !!process.env.DATABASE_URL;
const DB_TIMEOUT = 60_000;
const RUN_ID = randomUUID().slice(0, 8);

describe.skipIf(!RUN)("Estilos em preparação não podem ser escolhidos (integração)", { timeout: DB_TIMEOUT }, () => {
  let prisma: typeof import("@/lib/db").prisma;
  let cartService: typeof import("@/server/cartService");
  const cartIds: string[] = [];

  beforeAll(async () => {
    ({ prisma } = await import("@/lib/db"));
    cartService = await import("@/server/cartService");
  });

  afterAll(async () => {
    if (cartIds.length) await prisma.cart.deleteMany({ where: { id: { in: cartIds } } });
  });

  async function draft(presentation = "papel-luz") {
    const created = await cartService.createDraft({
      title: `Teste ${RUN_ID}`,
      message: "Mensagem de teste",
      presentation: presentation as "papel-luz",
      presentationOptions: { v: 1, effect: "none" },
    });
    cartIds.push(created.cart.id);
    return created;
  }

  it("criação com estilo em preparação: recusada e nenhuma linha nova", async () => {
    const before = await prisma.cart.count({ where: { title: `Forjado ${RUN_ID}` } });
    for (const id of ["ano-novo-amanhecer"] as const) {
      await expect(
        cartService.createDraft({ title: `Forjado ${RUN_ID}`, message: "x", presentation: id }),
      ).rejects.toMatchObject({ code: "invalid" });
    }
    expect(await prisma.cart.count({ where: { title: `Forjado ${RUN_ID}` } })).toBe(before);
  });

  it("autosave para estilo em preparação: recusado e a linha não muda", async () => {
    const { cart, editToken } = await draft("romantico");
    for (const id of ["ano-novo-amanhecer"] as const) {
      await expect(
        cartService.updateDraft(cart.id, editToken, { presentation: id, message: "não pode gravar" }),
      ).rejects.toMatchObject({ code: "invalid" });
    }
    const row = await prisma.cart.findUniqueOrThrow({ where: { id: cart.id } });
    expect(row.presentation).toBe("romantico");
    expect(row.message).toBe("Mensagem de teste");
  });

  it("os cinco estilos publicados continuam gravando e voltando iguais", async () => {
    const { cart, editToken } = await draft();
    for (const id of ["romantico", "noturno", "floral", "delicado", "papel-luz"] as const) {
      const saved = await cartService.updateDraft(cart.id, editToken, { presentation: id });
      expect(saved.presentation).toBe(id);
      expect((await prisma.cart.findUniqueOrThrow({ where: { id: cart.id } })).presentation).toBe(id);
    }
  });

  it("Natal liberado: nasce, troca, salva os efeitos do tema e volta igual do banco", async () => {
    const created = await cartService.createDraft({
      title: `Natal ${RUN_ID}`,
      message: "Feliz Natal",
      presentation: "natal-laco",
      theme: "celebracao",
      presentationOptions: { v: 1, effect: "estrelas" },
    });
    cartIds.push(created.cart.id);
    expect(created.cart.presentation).toBe("natal-laco");
    for (const effect of ["neve", "brilho", "none", "estrelas"] as const) {
      const saved = await cartService.updateDraft(created.cart.id, created.editToken, {
        presentationOptions: { v: 1, effect },
      });
      expect(saved.presentationOptions).toEqual({ v: 1, effect });
    }
    // Efeito de outro tema continua recusado.
    await expect(
      cartService.updateDraft(created.cart.id, created.editToken, { presentationOptions: { v: 1, effect: "confete" } }),
    ).rejects.toMatchObject({ code: "invalid" });
    const { cart, editToken } = await draft("romantico");
    const switched = await cartService.updateDraft(cart.id, editToken, { presentation: "natal-laco", theme: "celebracao" });
    expect(switched.presentation).toBe("natal-laco");
    const row = await prisma.cart.findUniqueOrThrow({ where: { id: cart.id } });
    expect(row.presentation).toBe("natal-laco");
    expect(resolveExperience(row)).toMatchObject({ kind: "presentation", preset: { id: "natal-laco" }, effect: "none" });
  });

  it("linha com estilo em preparação gravado por fora continua editável sem trocar o estilo", async () => {
    const { cart, editToken } = await draft();
    await prisma.cart.update({ where: { id: cart.id }, data: { presentation: "ano-novo-amanhecer" } });
    const saved = await cartService.updateDraft(cart.id, editToken, {
      presentation: "ano-novo-amanhecer",
      message: "Texto salvo",
    });
    expect(saved.message).toBe("Texto salvo");
    expect(saved.presentation).toBe("ano-novo-amanhecer");
    // Abre pelo renderizador novo com o próprio preset (a cena cai na do Papel e Luz até existir).
    expect(resolveExperience(saved)).toMatchObject({ kind: "presentation", preset: { id: "ano-novo-amanhecer" } });
  });
});
