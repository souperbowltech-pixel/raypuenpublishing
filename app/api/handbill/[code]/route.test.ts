import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PDFDocument } from "pdf-lib";

/** GET /api/handbill/<code>, built from the real templates; the store and rate limit are faked. */

const byCode = vi.fn();
vi.mock("@/lib/partner-store", () => ({ partnerByCode: (...a: unknown[]) => byCode(...a) }));
let allowed = true;
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => ({ ok: allowed, retryAfter: 60 }), clientIp: () => "127.0.0.1" }));

const { GET } = await import("./route");

const get = (code: string, query = "") =>
  GET(new NextRequest(`https://puenpublishing.com/api/handbill/${code}${query}`), { params: { code } });

beforeEach(() => {
  byCode.mockReset().mockResolvedValue({ id: "c1", name: "Grace Church", level: "church", status: "confirmed", contactEmail: "office@grace.example" });
  allowed = true;
});

describe("GET /api/handbill/<code>", () => {
  it("downloads the church's single colour handbill by default", async () => {
    const res = await get("abcdefgh");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="Handbill-ABCDEFGH-single-colour.pdf"');
    const pdf = await PDFDocument.load(new Uint8Array(await res.arrayBuffer()));
    expect(pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
  }, 20_000);

  it("gives two per page in black and white on a landscape sheet", async () => {
    const res = await get("ABCDEFGH", "?layout=two-up&ink=bw");
    expect(res.headers.get("content-disposition")).toContain("two-per-page-black-and-white");
    const pdf = await PDFDocument.load(new Uint8Array(await res.arrayBuffer()));
    expect(pdf.getPage(0).getSize()).toEqual({ width: 792, height: 612 });
  }, 20_000);

  it("never puts the church's contact in the file", async () => {
    const res = await get("ABCDEFGH");
    expect(Buffer.from(await res.arrayBuffer()).toString("latin1")).not.toContain("office@grace.example");
  }, 20_000);

  it("holds back a pending church's handbill until it is confirmed, saying so", async () => {
    byCode.mockResolvedValueOnce({ id: "c1", name: "Grace Church", level: "church", status: "pending", contactEmail: null });
    const res = await get("ABCDEFGH");
    expect(res.status).toBe(403);
    expect(await res.text()).toContain("ready as soon as the church is confirmed");
  });

  it("has no handbill for a code that is not a church's", async () => {
    expect((await get("nope")).status).toBe(404);
    byCode.mockResolvedValueOnce("missing");
    expect((await get("ABCDEFGH")).status).toBe(404);
    byCode.mockResolvedValueOnce({ id: "u", name: "Pacific Union", level: "union", status: "confirmed", contactEmail: null });
    expect((await get("ABCDEFGH")).status).toBe(404);
  });

  it("answers 503 when the database cannot be read and 429 past the limit", async () => {
    byCode.mockResolvedValueOnce(null);
    expect((await get("ABCDEFGH")).status).toBe(503);
    allowed = false;
    const res = await get("ABCDEFGH");
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
  });
});
