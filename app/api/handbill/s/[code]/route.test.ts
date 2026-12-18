import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PDFDocument } from "pdf-lib";

/** GET /api/handbill/s/<code>, built from the real templates; the store and rate limit are faked. */

const byCode = vi.fn();
vi.mock("@/lib/sharer-store", () => ({ sharerByCode: (...a: unknown[]) => byCode(...a) }));
let allowed = true;
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => ({ ok: allowed, retryAfter: 60 }), clientIp: () => "127.0.0.1" }));

const { GET } = await import("./route");

const get = (code: string, query = "") =>
  GET(new NextRequest(`https://puenpublishing.com/api/handbill/s/${code}${query}`), { params: { code } });

beforeEach(() => {
  byCode.mockReset().mockResolvedValue({ id: "s1", code: "ABCDEFGH", name: "Ana", email: "ana@example.com", partnerId: null, createdAt: "x" });
  allowed = true;
});

describe("GET /api/handbill/s/<code>", () => {
  it("downloads the sharer's handbill, without their address in it", async () => {
    const res = await get("ABCDEFGH", "?layout=two-up&ink=bw");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="Handbill-ABCDEFGH-two-per-page-black-and-white.pdf"');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect((await PDFDocument.load(bytes)).getTitle()).toBe("Puen Publishing handbill: Ana");
    expect(Buffer.from(bytes).toString("latin1")).not.toContain("ana@example.com");
  }, 20_000);

  it("has none for an unknown or impossible code, and says so in words", async () => {
    expect((await get("nope")).status).toBe(404);
    byCode.mockResolvedValueOnce("missing");
    const res = await get("ABCDEFGH");
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("There is no handbill for this link.");
  });

  it("answers 503 when the sharer cannot be read and 429 past the limit", async () => {
    byCode.mockResolvedValueOnce(null);
    expect((await get("ABCDEFGH")).status).toBe(503);
    allowed = false;
    expect((await get("ABCDEFGH")).status).toBe(429);
  });
});
