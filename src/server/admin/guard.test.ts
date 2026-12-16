/**
 * Guardas de página e de API (sem banco): sem sessão válida, a página
 * redireciona ao login antes de renderizar qualquer coisa e a API responde
 * 401. Também cobre o painel com o admin não configurado.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { ApiError } from "@/server/errors";

const { cookieStore, redirectMock, validateMock, metricsMock, activityMock } = vi.hoisted(() => ({
  cookieStore: new Map<string, string>(),
  redirectMock: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
  validateMock: vi.fn(),
  metricsMock: vi.fn(),
  activityMock: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieStore.has(name) ? { name, value: cookieStore.get(name)! } : undefined),
  }),
}));
vi.mock("@/server/admin/dashboard/metrics", () => ({
  loadDashboardMetrics: metricsMock,
  loadRecentActivity: activityMock,
}));
vi.mock("next/navigation", () => ({ redirect: redirectMock, useRouter: () => ({}) }));
vi.mock("@/server/admin/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/admin/session")>()),
  validateAdminSession: validateMock,
}));

const { hashAdminPassword } = await import("@/server/admin/password");
const { requireAdminPage, requireAdminApi } = await import("@/server/admin/guard");

/** Procura um componente na árvore de elementos devolvida por um Server Component. */
function containsComponent(node: unknown, component: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some((child) => containsComponent(child, component));
  const element = node as { type?: unknown; props?: { children?: unknown } };
  return element.type === component || containsComponent(element.props?.children, component);
}

const SESSION = {
  id: "s1",
  createdAt: new Date(),
  expiresAt: new Date(Date.now() + 3600_000),
  idleExpiresAt: new Date(Date.now() + 3600_000),
};

beforeEach(async () => {
  vi.stubEnv("APP_ENV", "local");
  vi.stubEnv("ADMIN_PASSWORD_HASH", await hashAdminPassword("frase-senha de teste longa", { log2N: 14, r: 8, p: 1 }));
  vi.stubEnv("ADMIN_LOGIN_EMAIL", "admin@exemplo.test");
});

afterEach(() => {
  cookieStore.clear();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("requireAdminPage", () => {
  it("sem cookie: redireciona ao login", async () => {
    validateMock.mockResolvedValue(null);
    await expect(requireAdminPage()).rejects.toThrow("NEXT_REDIRECT:/admin/login");
  });

  it("cookie inválido (adulterado, expirado ou revogado): redireciona ao login", async () => {
    cookieStore.set("antero_admin", "x".repeat(43));
    validateMock.mockResolvedValue(null);
    await expect(requireAdminPage()).rejects.toThrow("NEXT_REDIRECT:/admin/login");
    expect(validateMock.mock.calls[0][0]).toBe("x".repeat(43));
  });

  it("sessão válida: devolve a sessão", async () => {
    cookieStore.set("antero_admin", "y".repeat(43));
    validateMock.mockResolvedValue(SESSION);
    await expect(requireAdminPage()).resolves.toEqual(SESSION);
  });

  it("admin não configurado: redireciona sem nem consultar sessão", async () => {
    vi.stubEnv("ADMIN_PASSWORD_HASH", "");
    vi.stubEnv("ADMIN_LOGIN_EMAIL", "");
    cookieStore.set("antero_admin", "y".repeat(43));
    await expect(requireAdminPage()).rejects.toThrow("NEXT_REDIRECT:/admin/login");
    expect(validateMock).not.toHaveBeenCalled();
  });

  it("em produção lê o cookie __Host- (e ignora o de nome sem prefixo)", async () => {
    vi.stubEnv("APP_ENV", "production");
    cookieStore.set("antero_admin", "z".repeat(43));
    validateMock.mockResolvedValue(null);
    await expect(requireAdminPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(validateMock.mock.calls[0][0]).toBeUndefined();
  });
});

describe("requireAdminApi", () => {
  function req(cookie?: string) {
    return new Request("https://cartas.anterosistemas.com.br/api/admin/x", {
      headers: cookie ? { cookie } : {},
    });
  }

  it("sem sessão válida: ApiError 401", async () => {
    validateMock.mockResolvedValue(null);
    const err = await requireAdminApi(req()).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(401);
  });

  it("admin não configurado: 401 mesmo com cookie", async () => {
    vi.stubEnv("ADMIN_LOGIN_EMAIL", "");
    const err = await requireAdminApi(req(`antero_admin=${"y".repeat(43)}`)).catch((e) => e);
    expect(err.status).toBe(401);
    expect(validateMock).not.toHaveBeenCalled();
  });

  it("sessão válida: devolve a sessão", async () => {
    validateMock.mockResolvedValue(SESSION);
    await expect(requireAdminApi(req(`antero_admin=${"y".repeat(43)}`))).resolves.toEqual(SESSION);
  });
});

describe("páginas", () => {
  it("/admin sem sessão: nada é renderizado nem consultado (redirect antes de ler o banco)", async () => {
    validateMock.mockResolvedValue(null);
    const searchParams = vi.fn(async () => ({ periodo: "7d" }));
    const { default: AdminHomePage } = await import("@/app/admin/page");
    await expect(AdminHomePage({ searchParams: searchParams() })).rejects.toThrow("NEXT_REDIRECT:/admin/login");
    expect(metricsMock).not.toHaveBeenCalled();
    expect(activityMock).not.toHaveBeenCalled();
  });

  it("/admin com sessão: carrega os indicadores do período pedido", async () => {
    cookieStore.set("antero_admin", "y".repeat(43));
    validateMock.mockResolvedValue(SESSION);
    metricsMock.mockResolvedValue({
      carts: { created: 0, createdWithMessage: 0, published: 0, publishedViaMockOnly: 0 },
      sales: { cartsSold: 0, approvedPayments: 0, cartsWithDuplicateCharges: 0 },
      revenue: { grossCents: 0, reversedCents: 0, netCents: 0 },
      refunds: { refundedCount: 0, refundedCents: 0, chargebackCount: 0, chargebackCents: 0, withoutApprovalCount: 0 },
      pending: { orders: 0, withCharge: 0, cents: 0 },
      mock: { approvedPayments: 0 },
      daily: [],
    });
    activityMock.mockResolvedValue({ orders: [], publications: [] });
    const { default: AdminHomePage } = await import("@/app/admin/page");
    await AdminHomePage({ searchParams: Promise.resolve({ periodo: "7d" }) });
    expect(metricsMock).toHaveBeenCalledTimes(1);
    expect(metricsMock.mock.calls[0][0]).toMatchObject({ key: "7d" });
    expect(metricsMock.mock.calls[0][0].days).toHaveLength(7);
  });

  it("/admin/login com o admin desligado: mostra indisponível, sem formulário", async () => {
    vi.stubEnv("ADMIN_PASSWORD_HASH", "");
    vi.stubEnv("ADMIN_LOGIN_EMAIL", "");
    const { default: AdminLoginPage } = await import("@/app/admin/login/page");
    const { AdminLoginForm } = await import("@/components/admin/AdminLoginForm");
    const element = await AdminLoginPage();
    expect(JSON.stringify(element)).toContain("Acesso indisponível");
    expect(containsComponent(element, AdminLoginForm)).toBe(false);
    expect(validateMock).not.toHaveBeenCalled();
  });

  it("/admin/login sem sessão: mostra o formulário", async () => {
    validateMock.mockResolvedValue(null);
    const { default: AdminLoginPage } = await import("@/app/admin/login/page");
    const { AdminLoginForm } = await import("@/components/admin/AdminLoginForm");
    expect(containsComponent(await AdminLoginPage(), AdminLoginForm)).toBe(true);
  });

  it("/admin/login com sessão válida: vai direto para /admin", async () => {
    cookieStore.set("antero_admin", "y".repeat(43));
    validateMock.mockResolvedValue(SESSION);
    const { default: AdminLoginPage } = await import("@/app/admin/login/page");
    await expect(AdminLoginPage()).rejects.toThrow("NEXT_REDIRECT:/admin");
  });
});
