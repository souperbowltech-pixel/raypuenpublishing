import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** /c/<code>: remembers the church, always lands the family on the kit page. */

const byCode = vi.fn();
vi.mock("@/lib/partner-store", () => ({ partnerByCode: (...a: unknown[]) => byCode(...a) }));
let allowed = true;
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => ({ ok: allowed, retryAfter: 60 }), clientIp: () => "127.0.0.1" }));

const { GET } = await import("./route");

const visit = (code: string, cookie?: string) =>
  GET(new NextRequest(`https://puenpublishing.com/c/${code}`, { headers: cookie ? { cookie } : {} }), { params: { code } });

beforeEach(() => {
  byCode.mockReset().mockResolvedValue({ id: "c1", name: "Grace Church", level: "church", status: "pending", contactEmail: null });
  allowed = true;
});

describe("GET /c/<code>", () => {
  it("remembers a church for 30 days, then sends the family to the free kit", async () => {
    const res = await visit("abcd%20efgh");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://puenpublishing.com/welcome?ref=church");
    expect(byCode).toHaveBeenCalledWith("ABCDEFGH");
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toContain("puen_church=ABCDEFGH");
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    // A sale credits only a link followed in the last 30 days (cookie stuffing guard, N6).
    expect(cookie).toContain(`Max-Age=${30 * 24 * 60 * 60}`);
  });

  it("keeps the first church a family came through, while it is still a church", async () => {
    const res = await visit("ABCDEFGH", "puen_church=HGFEDCBA");
    expect(res.status).toBe(307);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(byCode).toHaveBeenCalledTimes(1);
    expect(byCode).toHaveBeenCalledWith("HGFEDCBA");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("replaces a cookie that no longer names a church", async () => {
    for (const held of ["missing", { id: "u", name: "Pacific Union", level: "union", status: "confirmed", contactEmail: null }]) {
      byCode.mockResolvedValueOnce(held);
      const res = await visit("ABCDEFGH", "puen_church=HGFEDCBA");
      expect(res.headers.get("set-cookie")).toContain("puen_church=ABCDEFGH");
    }
  });

  it("keeps the held cookie when it cannot be checked, and sends the family on when a lookup throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    byCode.mockResolvedValueOnce(null);
    expect((await visit("ABCDEFGH", "puen_church=HGFEDCBA")).headers.get("set-cookie")).toBeNull();
    byCode.mockRejectedValueOnce(new Error("down"));
    const res = await visit("ABCDEFGH");
    expect(res.status).toBe(307);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("marks the cookie Secure in production only", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect((await visit("ABCDEFGH")).headers.get("set-cookie")).toMatch(/Secure/i);
    vi.unstubAllEnvs();
    expect((await visit("ABCDEFGH")).headers.get("set-cookie")).not.toMatch(/Secure/i);
  });

  it("still sends the family on, without a church, for any code that is not a church's", async () => {
    for (const answer of ["missing", null, { id: "u", name: "Pacific Union", level: "union", status: "confirmed", contactEmail: null }]) {
      byCode.mockResolvedValueOnce(answer);
      const res = await visit("ABCDEFGH");
      expect(res.headers.get("location")).toBe("https://puenpublishing.com/welcome?ref=church");
      expect(res.headers.get("set-cookie")).toBeNull();
    }
  });

  it("never asks the database for a code that cannot be one, nor past the limit", async () => {
    for (const code of ["nope", "%E0%A4%A"]) expect((await visit(code)).headers.get("set-cookie")).toBeNull();
    allowed = false;
    expect((await visit("ABCDEFGH")).status).toBe(307);
    expect(byCode).not.toHaveBeenCalled();
  });
});
