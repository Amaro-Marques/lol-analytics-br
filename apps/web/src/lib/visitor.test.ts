import { describe, expect, it } from "vitest";
import { normalizeVisitorIp, visitorId, visitorIpFromHeaders } from "./visitor";

function headers(values: Record<string, string>): (name: string) => string | null {
  return (name) => values[name] ?? null;
}

describe("visitorIpFromHeaders", () => {
  it("com VERCEL=1 usa x-vercel-forwarded-for e ignora x-forwarded-for", () => {
    expect(
      visitorIpFromHeaders(
        headers({
          "x-vercel-forwarded-for": "203.0.113.10, 10.0.0.1",
          "x-forwarded-for": "198.51.100.1",
        }),
        { VERCEL: "1" },
      ),
    ).toBe("203.0.113.10");
  });

  it("com VERCEL=1 cai para x-real-ip", () => {
    expect(visitorIpFromHeaders(headers({ "x-real-ip": "203.0.113.20" }), { VERCEL: "1" })).toBe(
      "203.0.113.20",
    );
  });

  it("com E2E=1 usa só x-e2e-visitor", () => {
    expect(
      visitorIpFromHeaders(
        headers({ "x-e2e-visitor": "203.0.113.30", "x-forwarded-for": "198.51.100.1" }),
        { E2E: "1" },
      ),
    ).toBe("203.0.113.30");
  });

  it("sem VERCEL nem E2E ignora cabeçalho forjado", () => {
    expect(
      visitorIpFromHeaders(
        headers({
          "x-e2e-visitor": "203.0.113.30",
          "x-vercel-forwarded-for": "203.0.113.10",
          "x-forwarded-for": "198.51.100.1",
        }),
        {},
      ),
    ).toBeNull();
  });
});

describe("normalizeVisitorIp", () => {
  it("agrupa IPv6 pelo /64", () => {
    expect(normalizeVisitorIp("2001:db8:abcd:0012:0000:0000:0000:0001")).toBe(
      "2001:db8:abcd:12::/64",
    );
    expect(normalizeVisitorIp("2001:db8:abcd:12:ffff::9")).toBe("2001:db8:abcd:12::/64");
  });

  it("recusa IP inválido", () => {
    expect(normalizeVisitorIp("not-an-ip")).toBeNull();
    expect(normalizeVisitorIp("999.1.1.1")).toBeNull();
  });
});

describe("visitorId", () => {
  it("é HMAC estável de 16 hex e não contém o IP", () => {
    const id = visitorId("203.0.113.10", "RGAPI-test-key");
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(id).toBe(visitorId("203.0.113.10", "RGAPI-test-key"));
    expect(id).not.toContain("203");
    expect(visitorId("203.0.113.11", "RGAPI-test-key")).not.toBe(id);
  });
});
