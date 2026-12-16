import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import robots from "@/app/robots";
import { PUBLIC_ROUTES } from "@/app/sitemap";

/**
 * Guarda estrutural do painel administrativo (mesmo espírito de
 * `maintenanceWiring.test.ts`): cobre as páginas e rotas que vierem depois.
 *
 * - toda página em `src/app/admin` (exceto o login) chama `requireAdminPage()`;
 * - todo handler em `src/app/api/admin` chama `requireAdminApi(` — a única
 *   exceção é o POST do login;
 * - as tabelas de admin só são tocadas por `src/server/admin`;
 * - nada fora da área administrativa importa `@/server/admin`, e nenhum
 *   componente de cliente importa (o que levaria código de servidor ao bundle).
 */

const APP_DIR = path.resolve(__dirname, "..");
const SRC_DIR = path.resolve(APP_DIR, "..");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const rel = (file: string) => path.relative(SRC_DIR, file).split(path.sep).join("/");
const isTest = (file: string) => /\.test\.tsx?$/.test(file);

const sourceFiles = walk(SRC_DIR)
  .filter((f) => /\.(ts|tsx)$/.test(f) && !isTest(f))
  .filter((f) => !f.includes(`${path.sep}generated${path.sep}`));

const ADMIN_AREAS = ["app/admin/", "app/api/admin/", "server/admin/", "components/admin/"];
const inAdminArea = (file: string) => ADMIN_AREAS.some((area) => rel(file).startsWith(area));

const PUBLIC_ADMIN_PAGES = new Set(["app/admin/login/page.tsx"]);
const UNAUTHENTICATED_HANDLERS = new Set(["app/api/admin/session/route.ts:POST"]);

function handlerBodies(source: string): Map<string, string> {
  const re = /export\s+(?:async\s+)?function\s+(GET|HEAD|OPTIONS|POST|PUT|PATCH|DELETE)\s*\(/g;
  const matches = [...source.matchAll(re)];
  const out = new Map<string, string>();
  matches.forEach((m, i) => {
    out.set(m[1], source.slice(m.index ?? 0, matches[i + 1]?.index ?? source.length));
  });
  return out;
}

describe("painel administrativo — autorização em todas as páginas e rotas", () => {
  const adminPages = sourceFiles.filter((f) => rel(f).startsWith("app/admin/") && path.basename(f) === "page.tsx");
  const adminRoutes = sourceFiles.filter(
    (f) => rel(f).startsWith("app/api/admin/") && path.basename(f) === "route.ts",
  );

  it("encontra as páginas e rotas do painel", () => {
    expect(adminPages.map(rel)).toContain("app/admin/page.tsx");
    expect(adminRoutes.map(rel)).toContain("app/api/admin/session/route.ts");
  });

  it.each(adminPages.map(rel))("%s", (file) => {
    if (PUBLIC_ADMIN_PAGES.has(file)) return;
    const source = readFileSync(path.join(SRC_DIR, file), "utf8");
    expect(source, `${file} precisa chamar requireAdminPage()`).toMatch(/await requireAdminPage\(\)/);
  });

  it.each(adminPages.map(rel))("%s é sempre dinâmica (credenciais só existem no runtime)", (file) => {
    const source = readFileSync(path.join(SRC_DIR, file), "utf8");
    expect(source).toMatch(/export const dynamic = "force-dynamic"/);
  });

  it.each(adminRoutes.map(rel))("%s", (file) => {
    const bodies = handlerBodies(readFileSync(path.join(SRC_DIR, file), "utf8"));
    expect(bodies.size).toBeGreaterThan(0);
    for (const [method, body] of bodies) {
      if (UNAUTHENTICATED_HANDLERS.has(`${file}:${method}`)) continue;
      expect(body, `${method} em ${file} precisa chamar requireAdminApi(req)`).toMatch(/requireAdminApi\(/);
    }
  });

  it("as consultas do dashboard só são importadas (em tempo de execução) pela página protegida /admin", () => {
    const runtimeImport = /import\s+(?!type\b)[^;]*?from\s+["']@\/server\/admin\/dashboard\/metrics["']/;
    const importers = sourceFiles.filter((f) => runtimeImport.test(readFileSync(f, "utf8"))).map(rel);
    expect(importers).toEqual(["app/admin/page.tsx"]);

    // A sessão é validada antes de ler parâmetros ou consultar o banco.
    const page = readFileSync(path.join(SRC_DIR, "app/admin/page.tsx"), "utf8");
    const guard = page.indexOf("await requireAdminPage()");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(page.indexOf("await searchParams"));
    expect(guard).toBeLessThan(page.indexOf("loadDashboardMetrics(period)"));
  });

  it("/admin/planos valida a sessão antes de consultar preços e histórico", () => {
    const page = readFileSync(path.join(SRC_DIR, "app/admin/planos/page.tsx"), "utf8");
    const guard = page.indexOf("await requireAdminPage()");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(page.indexOf("loadPlanPricingPage()"));
  });

  it("a alteração de preço só é importada (em tempo de execução) pela rota e pela página protegidas", () => {
    const runtimeImport = /import\s+(?!type\b)[^;]*?from\s+["']@\/server\/admin\/planPrices["']/;
    const importers = sourceFiles.filter((f) => runtimeImport.test(readFileSync(f, "utf8"))).map(rel).sort();
    expect(importers).toEqual(["app/admin/planos/page.tsx", "app/api/admin/plan-prices/route.ts"]);
  });

  it("as consultas de cartinhas só são importadas (em tempo de execução) pelas páginas protegidas de /admin/cartinhas", () => {
    const runtimeImport = /import\s+(?!type\b)[^;]*?from\s+["']@\/server\/admin\/carts\/(list|detail|history)["']/;
    const importers = sourceFiles.filter((f) => runtimeImport.test(readFileSync(f, "utf8"))).map(rel).sort();
    expect(importers).toEqual(["app/admin/cartinhas/[id]/page.tsx", "app/admin/cartinhas/page.tsx"]);
  });

  it("/admin/cartinhas e /admin/cartinhas/[id] validam a sessão antes de ler a URL ou consultar o banco", () => {
    const list = readFileSync(path.join(SRC_DIR, "app/admin/cartinhas/page.tsx"), "utf8");
    const listGuard = list.indexOf("await requireAdminPage()");
    expect(listGuard).toBeGreaterThan(-1);
    expect(listGuard).toBeLessThan(list.indexOf("await searchParams"));
    expect(listGuard).toBeLessThan(list.indexOf("listAdminCarts(query)"));

    const detail = readFileSync(path.join(SRC_DIR, "app/admin/cartinhas/[id]/page.tsx"), "utf8");
    const detailGuard = detail.indexOf("await requireAdminPage()");
    expect(detailGuard).toBeGreaterThan(-1);
    expect(detailGuard).toBeLessThan(detail.indexOf("await params"));
    expect(detailGuard).toBeLessThan(detail.indexOf("loadAdminCartDetail(id"));
  });

  it("a gestão de cartinhas é só leitura nesta etapa: nenhuma escrita em cartinha, foto ou pedido", () => {
    const files = sourceFiles.filter(
      (f) => rel(f).startsWith("server/admin/carts/") || rel(f).startsWith("app/admin/cartinhas/") || rel(f).startsWith("components/admin/carts/"),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      expect(readFileSync(f, "utf8"), rel(f)).not.toMatch(
        /\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(|\$executeRaw|getStorage\(|recordAdminAudit/,
      );
    }
  });

  it("nenhuma rota pública nova: a prévia do painel vive só dentro da página protegida", () => {
    const routes = sourceFiles.filter((f) => /\/(page|route)\.tsx?$/.test(f)).map(rel);
    expect(routes.filter((r) => /cartinha|preview|previa/i.test(r) && !r.startsWith("app/admin/"))).toEqual([]);
    expect(routes.filter((r) => r.startsWith("app/api/admin/")).sort()).toEqual([
      "app/api/admin/plan-prices/route.ts",
      "app/api/admin/session/route.ts",
      "app/api/admin/sessions/route.ts",
    ]);
  });

  it("o layout do painel não é usado como barreira (cada página se protege)", () => {
    const layout = readFileSync(path.join(SRC_DIR, "app/admin/layout.tsx"), "utf8");
    expect(layout).not.toMatch(/prisma|cookies\(/);
  });
});

describe("painel administrativo — nada vaza para rotas públicas", () => {
  it("só src/server/admin toca as tabelas de admin", () => {
    const offenders = sourceFiles
      .filter((f) => /prisma\.admin(Session|AuditLog)|\.admin(Session|AuditLog)\./.test(readFileSync(f, "utf8")))
      .map(rel)
      .filter((f) => !f.startsWith("server/admin/"));
    expect(offenders).toEqual([]);
  });

  it("só src/server/admin grava preço de plano (nenhuma rota pública cria ou altera PlanPrice)", () => {
    const offenders = sourceFiles
      .filter((f) => /planPrice\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\b/.test(readFileSync(f, "utf8")))
      .map(rel)
      .filter((f) => !f.startsWith("server/admin/"));
    expect(offenders).toEqual([]);
  });

  it("nenhum arquivo fora da área administrativa importa @/server/admin", () => {
    const offenders = sourceFiles
      .filter((f) => !inAdminArea(f))
      .filter((f) => /from\s+["']@\/server\/admin/.test(readFileSync(f, "utf8")))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it("nenhum componente de cliente importa código de servidor do painel", () => {
    const offenders = sourceFiles
      .filter((f) => /^\s*["']use client["']/m.test(readFileSync(f, "utf8")))
      .filter((f) => /from\s+["']@\/server\//.test(readFileSync(f, "utf8")))
      .map(rel);
    expect(offenders).toEqual([]);
  });

  it("/admin fica fora do sitemap e bloqueado no robots.txt", () => {
    expect(PUBLIC_ROUTES.map((r) => r.path).some((p) => p.startsWith("/admin"))).toBe(false);
    const rules = robots().rules;
    const disallow = (Array.isArray(rules) ? rules : [rules]).flatMap((r) => r.disallow ?? []);
    expect(disallow).toContain("/admin");
  });

  it("next.config marca /admin e /api/admin como não indexáveis", () => {
    const config = readFileSync(path.join(SRC_DIR, "..", "next.config.ts"), "utf8");
    expect(config).toMatch(/source: "\/admin\/:path\*"[\s\S]{0,200}noindex/);
    expect(config).toMatch(/source: "\/api\/admin\/:path\*"[\s\S]{0,200}noindex/);
  });
});
