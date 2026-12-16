/**
 * Partes HTTP do painel (sem banco): cookie de sessão, leitura do cookie,
 * proteção de origem (CSRF) e IP do cliente.
 */
import { describe, it, expect, vi } from "vitest";
import { ApiError } from "@/server/errors";

vi.mock("@/lib/db", () => ({ prisma: {} }));

const {
  buildClearedSessionCookie,
  buildSessionCookie,
  readSessionTokenFromHeader,
  sessionCookieName,
  generateSessionToken,
  hashSessionToken,
} = await import("@/server/admin/session");
const { assertSameOriginMutation, clientIpFromRequest, normalizeClientIp } = await import("@/server/admin/request");

const SITE = "https://cartas.anterosistemas.com.br";

describe("cookie de sessão", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  const expiresAt = new Date(now.getTime() + 12 * 60 * 60 * 1000);

  it("em produção: __Host-, Secure, HttpOnly, SameSite=Strict, Path=/ e sem Domain", () => {
    const cookie = buildSessionCookie("tok", expiresAt, true, now);
    expect(cookie.startsWith("__Host-antero_admin=tok;")).toBe(true);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("Max-Age=43200");
    expect(cookie).not.toMatch(/domain=/i);
  });

  it("fora de produção (http://localhost): sem Secure e sem o prefixo que o exige", () => {
    const cookie = buildSessionCookie("tok", expiresAt, false, now);
    expect(cookie.startsWith("antero_admin=tok;")).toBe(true);
    expect(cookie).not.toContain("Secure");
    expect(cookie).toContain("HttpOnly");
  });

  it("logout apaga o cookie (Max-Age=0, valor vazio)", () => {
    expect(buildClearedSessionCookie(true)).toMatch(/^__Host-antero_admin=; Path=\/; Max-Age=0; HttpOnly; SameSite=Strict; Secure$/);
  });

  it("lê só o cookie do painel, entre vários", () => {
    const header = `outro=1; ${sessionCookieName(true)}=abc; antero_admin=errado`;
    expect(readSessionTokenFromHeader(header, true)).toBe("abc");
    expect(readSessionTokenFromHeader("outro=1", true)).toBeNull();
    expect(readSessionTokenFromHeader(null, true)).toBeNull();
    expect(readSessionTokenFromHeader(`${sessionCookieName(true)}=`, true)).toBeNull();
  });

  it("token de 256 bits; o banco recebe só o SHA-256", () => {
    const token = generateSessionToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashSessionToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashSessionToken(token)).not.toContain(token);
    expect(generateSessionToken()).not.toBe(token);
  });
});

describe("assertSameOriginMutation (CSRF)", () => {
  function request(headers: Record<string, string>) {
    return new Request(`${SITE}/api/admin/session`, { method: "POST", headers });
  }

  function expectCode(fn: () => void, code: string) {
    try {
      fn();
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).code).toBe(code);
      return;
    }
    throw new Error("deveria ter lançado");
  }

  it("aceita a mesma origem com JSON", () => {
    expect(() =>
      assertSameOriginMutation(
        request({ origin: SITE, "sec-fetch-site": "same-origin", "content-type": "application/json" }),
        { json: true },
      ),
    ).not.toThrow();
  });

  it("recusa requisição sem Origin", () => {
    expectCode(() => assertSameOriginMutation(request({ "content-type": "application/json" })), "forbidden");
  });

  it("recusa outra origem, inclusive subdomínio parecido", () => {
    expectCode(() => assertSameOriginMutation(request({ origin: "https://evil.example" })), "forbidden");
    expectCode(
      () => assertSameOriginMutation(request({ origin: "https://cartas.anterosistemas.com.br.evil.example" })),
      "forbidden",
    );
    expectCode(() => assertSameOriginMutation(request({ origin: "null" })), "forbidden");
  });

  it("recusa Sec-Fetch-Site de outro site mesmo com Origin forjável", () => {
    expectCode(
      () => assertSameOriginMutation(request({ origin: SITE, "sec-fetch-site": "cross-site" })),
      "forbidden",
    );
  });

  it("exige JSON quando há corpo: formulário HTML de outro site não passa", () => {
    expectCode(
      () =>
        assertSameOriginMutation(request({ origin: SITE, "content-type": "application/x-www-form-urlencoded" }), {
          json: true,
        }),
      "invalid",
    );
  });
});

describe("clientIpFromRequest", () => {
  it("usa o último X-Forwarded-For (o que o proxy acrescentou), não o primeiro (forjável)", () => {
    const req = new Request(SITE, { headers: { "x-forwarded-for": "1.1.1.1, 203.0.113.7" } });
    expect(clientIpFromRequest(req)).toBe("203.0.113.7");
  });

  it("ignora X-Real-IP (forjável sem proxy) e lixo no X-Forwarded-For", () => {
    expect(clientIpFromRequest(new Request(SITE, { headers: { "x-real-ip": "198.51.100.2" } }))).toBeNull();
    expect(clientIpFromRequest(new Request(SITE))).toBeNull();
    expect(clientIpFromRequest(new Request(SITE, { headers: { "x-forwarded-for": "1.1.1.1, não-é-ip" } }))).toBeNull();
  });

  it("um cliente não escapa do limite trocando o que escreve antes do proxy", () => {
    const keys = ["9.9.9.9", "8.8.8.8, 7.7.7.7", "admin"].map((forged) =>
      clientIpFromRequest(new Request(SITE, { headers: { "x-forwarded-for": `${forged}, 203.0.113.7` } })),
    );
    expect(new Set(keys)).toEqual(new Set(["203.0.113.7"]));
  });
});

describe("normalizeClientIp", () => {
  it("IPv4 como está; IPv4 mapeado em IPv6 vira IPv4", () => {
    expect(normalizeClientIp("203.0.113.7")).toBe("203.0.113.7");
    expect(normalizeClientIp("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });

  it("IPv6 agrupado por /64: trocar o fim do endereço não gera chave nova", () => {
    const a = normalizeClientIp("2001:db8:abcd:12:1::1");
    expect(a).toBe("2001:db8:abcd:12::/64");
    expect(normalizeClientIp("2001:0DB8:ABCD:0012:ffff:ffff:ffff:ffff")).toBe(a);
    expect(normalizeClientIp("2001:db8:abcd:13::1")).not.toBe(a);
    expect(normalizeClientIp("::1")).toBe("0:0:0:0::/64");
  });

  it("recusa o que não é IP", () => {
    for (const raw of ["", "unknown", "203.0.113.7:443", "[2001:db8::1]", "999.1.1.1"]) {
      expect(normalizeClientIp(raw)).toBeNull();
    }
  });
});
