/**
 * Estilo `ready: false` não pode ser escolhido pelo servidor (D81, temas
 * comemorativos). Hoje: Natal liberado, Ano-Novo ainda em preparação. O Zod aceita todo id registrado; quem fecha a escolha é
 * o `cartService`, nos dois caminhos de escrita do rascunho:
 * - `createDraft` (POST /api/carts, com o patch inicial);
 * - `updateDraft` (PATCH /api/carts/[id], o autosave).
 *
 * Sem banco: o Prisma é simulado e as escritas são observadas. O mesmo contrato
 * contra o PostgreSQL está em `presentationReady.integration.test.ts`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { generateEditToken, hashEditToken } from "@/lib/editToken";
import { draftUpdateSchema } from "@/server/schemas";
import { PRESENTATION_IDS, getPreset, isSelectablePresentation, presets } from "@/content/presentation/presets";

const db = vi.hoisted(() => ({
  findUnique: vi.fn(),
  updateMany: vi.fn(),
  create: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: { cart: { findUnique: db.findUnique, updateMany: db.updateMany, create: db.create } },
}));

const { createDraft, updateDraft } = await import("@/server/cartService");

const TOKEN = generateEditToken();
const NOT_READY = presets.filter((p) => !p.ready).map((p) => p.id);
const READY = presets.filter((p) => p.ready).map((p) => p.id);

function row(overrides: Record<string, unknown> = {}) {
  const at = new Date("2026-12-16T12:00:00.000Z");
  return {
    id: "cart_1",
    slug: null,
    status: "DRAFT",
    editTokenHash: hashEditToken(TOKEN),
    recipientType: "namorada",
    recipientName: "Ana",
    occasion: null,
    title: "Para Ana",
    message: "Uma mensagem de teste",
    senderName: "",
    signature: "",
    theme: "delicado",
    musicVideoId: null,
    musicUrl: null,
    musicTitle: null,
    musicChannelTitle: null,
    musicThumbnailUrl: null,
    musicSource: null,
    relationshipStartDate: null,
    showRelationshipCounter: false,
    planType: null,
    expiresAt: null,
    publishedAt: null,
    createdAt: at,
    updatedAt: at,
    presentation: "papel-luz",
    presentationOptions: { v: 1, effect: "petalas" },
    publicId: null,
    sharePreviewVersion: null,
    media: [],
    ...overrides,
  };
}

/** O que a API recebe de fato: o corpo passa pelo Zod antes do serviço. */
function parsed(body: unknown) {
  const result = draftUpdateSchema.safeParse(body);
  if (!result.success) throw new Error("o schema recusou o corpo do teste");
  return result.data;
}

beforeEach(() => {
  db.findUnique.mockReset();
  db.updateMany.mockReset().mockResolvedValue({ count: 1 });
  db.create.mockReset().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => row(data));
});

describe("pré-condições do registro", () => {
  it("há estilos registrados e ainda não prontos, e o Zod os aceita (por isso a regra vive no serviço)", () => {
    expect(NOT_READY).toEqual(["ano-novo-amanhecer"]);
    expect(READY).toContain("natal-laco");
    for (const id of NOT_READY) {
      expect(PRESENTATION_IDS).toContain(id);
      expect(draftUpdateSchema.safeParse({ presentation: id }).success).toBe(true);
      expect(isSelectablePresentation(id)).toBe(false);
    }
  });
});

describe("createDraft", () => {
  it.each(NOT_READY)("recusa nascer com o estilo indisponível %s, sem gravar nada", async (id) => {
    await expect(
      createDraft(parsed({ presentation: id, presentationOptions: { v: 1, effect: "brilho" } })),
    ).rejects.toMatchObject({ code: "invalid" });
    expect(db.create).not.toHaveBeenCalled();
  });

  it.each(READY)("aceita nascer com o estilo pronto %s", async (id) => {
    const { cart } = await createDraft(parsed({ presentation: id, theme: getPreset(id).legacyTheme }));
    expect(cart.presentation).toBe(id);
    expect(db.create).toHaveBeenCalledOnce();
  });

  it("sem estilo no patch (cliente antigo), cria como sempre", async () => {
    await createDraft(parsed({ title: "Oi" }));
    await createDraft(undefined);
    expect(db.create).toHaveBeenCalledTimes(2);
  });
});

describe("updateDraft", () => {
  it.each(NOT_READY)("recusa trocar para o estilo indisponível %s, sem gravar nada", async (id) => {
    db.findUnique.mockResolvedValue(row());
    await expect(updateDraft("cart_1", TOKEN, parsed({ presentation: id }))).rejects.toMatchObject({
      code: "invalid",
    });
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("recusa também no patch completo do autosave (estilo + efeito + texto juntos)", async () => {
    db.findUnique.mockResolvedValue(row());
    const body = {
      presentation: "ano-novo-amanhecer",
      theme: "celebracao",
      presentationOptions: { v: 1, effect: "brilho" },
      message: "Texto novo",
      clientUpdatedAt: "2026-12-16T12:00:00.000Z",
    };
    await expect(updateDraft("cart_1", TOKEN, parsed(body))).rejects.toMatchObject({ code: "invalid" });
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it.each(READY)("troca normalmente para o estilo pronto %s", async (id) => {
    db.findUnique.mockResolvedValue(row({ presentation: id === "papel-luz" ? "delicado" : "papel-luz" }));
    await updateDraft("cart_1", TOKEN, parsed({ presentation: id }));
    expect(db.updateMany).toHaveBeenCalledOnce();
    expect(db.updateMany.mock.calls[0][0].data).toMatchObject({ presentation: id });
  });

  it("autosave sem trocar de estilo continua salvando", async () => {
    db.findUnique.mockResolvedValue(row());
    await updateDraft("cart_1", TOKEN, parsed({ presentation: "papel-luz", message: "Outro texto" }));
    expect(db.updateMany).toHaveBeenCalledOnce();
  });

  it("Natal liberado: o patch completo do autosave (estilo + efeito padrão + texto) grava", async () => {
    db.findUnique.mockResolvedValue(row());
    const body = {
      presentation: "natal-laco",
      theme: "celebracao",
      presentationOptions: { v: 1, effect: "estrelas" },
      message: "Texto novo",
      clientUpdatedAt: "2026-12-16T12:00:00.000Z",
    };
    await updateDraft("cart_1", TOKEN, parsed(body));
    expect(db.updateMany).toHaveBeenCalledOnce();
    expect(db.updateMany.mock.calls[0][0].data).toMatchObject({
      presentation: "natal-laco",
      presentationOptions: { v: 1, effect: "estrelas" },
    });
  });

  it("rascunho que já tem um estilo que deixou de estar pronto continua salvando o texto (reenviar não é escolher)", async () => {
    db.findUnique.mockResolvedValue(row({ presentation: "ano-novo-amanhecer", presentationOptions: { v: 1, effect: "brilho" } }));
    await updateDraft("cart_1", TOKEN, parsed({ presentation: "ano-novo-amanhecer", message: "Outro texto" }));
    expect(db.updateMany).toHaveBeenCalledOnce();
  });

  it("efeitos dos temas comemorativos (estrelas, neve, confete) não são aceitos nos estilos publicados", async () => {
    for (const effect of ["estrelas", "neve", "confete"]) {
      db.findUnique.mockResolvedValue(row());
      await expect(
        updateDraft("cart_1", TOKEN, parsed({ presentationOptions: { v: 1, effect } })),
      ).rejects.toMatchObject({ code: "invalid" });
    }
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("token inválido continua sendo recusado antes de qualquer regra de estilo", async () => {
    db.findUnique.mockResolvedValue(row());
    await expect(updateDraft("cart_1", "outro", parsed({ presentation: "ano-novo-amanhecer" }))).rejects.toMatchObject({
      code: "unauthorized",
    });
  });
});
