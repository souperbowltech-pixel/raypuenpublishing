import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** /s/<code>: the shared referral rules (lib/referral-cookie.ts) with a sharer. */

const byCode = vi.fn();
vi.mock("@/lib/sharer-store", () => ({ sharerByCode: (...a: unknown[]) => byCode(...a) }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => ({ ok: true, retryAfter: 60 }), clientIp: () => "127.0.0.1" }));

const { GET } = await import("./route");

const visit = (code: string, cookie?: string) =>
  GET(new NextRequest(`https://puenpublishing.com/s/${code}`, { headers: cookie ? { cookie } : {} }), { params: { code } });

beforeEach(() => {
  byCode.mockReset().mockResolvedValue({ id: "s1", code: "ABCDEFGH", name: "Ana", email: "ana@example.com", partnerId: null, createdAt: "x" });
});

describe("GET /s/<code>", () => {
  it("remembers the sharer and sends the family to the free kit", async () => {
    const res = await visit("abcdefgh");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://puenpublishing.com/welcome?ref=direct");
    expect(res.headers.get("set-cookie")).toContain("puen_sharer=ABCDEFGH");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("keeps the first sharer, replaces one that is gone, and never touches the church cookie", async () => {
    expect((await visit("ABCDEFGH", "puen_sharer=HGFEDCBA")).headers.get("set-cookie")).toBeNull();
    byCode.mockResolvedValueOnce("missing");
    expect((await visit("ABCDEFGH", "puen_sharer=HGFEDCBA")).headers.get("set-cookie")).toContain("puen_sharer=ABCDEFGH");
    const res = await visit("ABCDEFGH", "puen_church=HGFEDCBA");
    expect(res.headers.get("set-cookie")).not.toContain("puen_church");
  });

  it("sends the family on without a sharer for an unknown code or an outage", async () => {
    for (const answer of ["missing", null]) {
      byCode.mockResolvedValueOnce(answer);
      const res = await visit("ABCDEFGH");
      expect(res.status).toBe(307);
      expect(res.headers.get("set-cookie")).toBeNull();
    }
  });
});
