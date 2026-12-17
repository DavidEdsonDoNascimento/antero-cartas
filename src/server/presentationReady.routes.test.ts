/**
 * Requisições diretas à API (sem passar pelo editor): o Ano-Novo, ainda em
 * preparação, é recusado com 400 em POST /api/carts e PATCH /api/carts/[id],
 * sem nada gravado; o Natal, liberado, é aceito. Serviço real, Prisma simulado.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { generateEditToken, hashEditToken } from "@/lib/editToken";

const db = vi.hoisted(() => ({
  findUnique: vi.fn(),
  updateMany: vi.fn(),
  create: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: { cart: { findUnique: db.findUnique, updateMany: db.updateMany, create: db.create } },
}));

const { POST } = await import("@/app/api/carts/route");
const { PATCH } = await import("@/app/api/carts/[id]/route");

const TOKEN = generateEditToken();

function row(overrides: Record<string, unknown> = {}) {
  const at = new Date("2026-12-16T12:00:00.000Z");
  return {
    id: "cart_1",
    slug: null,
    status: "DRAFT",
    editTokenHash: hashEditToken(TOKEN),
    recipientType: null,
    recipientName: "Ana",
    occasion: null,
    title: "Para Ana",
    message: "Mensagem",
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

const post = (body: unknown) =>
  POST(new Request("http://localhost/api/carts", { method: "POST", body: JSON.stringify(body) }));

const patch = (body: unknown) =>
  PATCH(
    new Request("http://localhost/api/carts/cart_1", {
      method: "PATCH",
      headers: { "content-type": "application/json", "x-cart-edit-token": TOKEN },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "cart_1" }) },
  );

beforeEach(() => {
  db.findUnique.mockReset().mockResolvedValue(row());
  db.updateMany.mockReset().mockResolvedValue({ count: 1 });
  db.create.mockReset().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => row(data));
});

describe("POST /api/carts", () => {
  it("Ano-Novo: 400 e nenhuma linha criada", async () => {
    const res = await post({ presentation: "ano-novo-amanhecer", presentationOptions: { v: 1, effect: "confete" } });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Este estilo ainda não está disponível.");
    expect(db.create).not.toHaveBeenCalled();
  });

  it("Natal: 201, nasce com o estilo e o efeito padrão", async () => {
    const res = await post({ presentation: "natal-laco", theme: "celebracao", presentationOptions: { v: 1, effect: "estrelas" } });
    expect(res.status).toBe(201);
    expect(db.create).toHaveBeenCalledOnce();
    expect(db.create.mock.calls[0][0].data).toMatchObject({ presentation: "natal-laco" });
  });
});

describe("PATCH /api/carts/[id]", () => {
  it("Ano-Novo: 400 e a linha não muda (nem no autosave completo)", async () => {
    const res = await patch({
      presentation: "ano-novo-amanhecer",
      theme: "celebracao",
      presentationOptions: { v: 1, effect: "brilho" },
      message: "não pode gravar",
    });
    expect(res.status).toBe(400);
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("Natal: 200 e grava estilo e efeito", async () => {
    const res = await patch({ presentation: "natal-laco", theme: "celebracao", presentationOptions: { v: 1, effect: "neve" } });
    expect(res.status).toBe(200);
    expect(db.updateMany.mock.calls[0][0].data).toMatchObject({
      presentation: "natal-laco",
      presentationOptions: { v: 1, effect: "neve" },
    });
  });

  it("Natal com efeito de outro tema (confete): 400", async () => {
    db.findUnique.mockResolvedValue(row({ presentation: "natal-laco", presentationOptions: { v: 1, effect: "estrelas" } }));
    const res = await patch({ presentationOptions: { v: 1, effect: "confete" } });
    expect(res.status).toBe(400);
    expect(db.updateMany).not.toHaveBeenCalled();
  });
});
