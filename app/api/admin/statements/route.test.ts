import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

/** The statement CSV, with the admin gate and the store faked at their edges. */

let signedIn = true;
vi.mock("@/lib/campaign-admin", () => ({
  campaignAdminGate: async () => (signedIn ? null : NextResponse.json({ error: "Sign in" }, { status: 401 })),
}));
const statement = vi.fn();
vi.mock("@/lib/statement-store", () => ({ creditStatement: (...a: unknown[]) => statement(...a) }));

const { GET } = await import("./route");
const get = (query = "") => GET(new NextRequest(`https://puenpublishing.com/api/admin/statements${query}`));

beforeEach(() => {
  signedIn = true;
  statement.mockReset().mockResolvedValue([
    { kind: "church", partnerId: "c1", sharerId: null, name: "Grace Church", email: null, orders: 1, books: 2, owedCents: 500, unpricedBooks: 0 },
  ]);
});

describe("GET /api/admin/statements", () => {
  it("downloads the month's statement as a CSV, never cached", async () => {
    const res = await get("?month=2026-12");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="puen-statement-2026-12.csv"');
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(statement).toHaveBeenCalledWith("2026-12-01T08:00:00.000Z", "2027-01-01T08:00:00.000Z");
    expect(await res.text()).toContain('"Grace Church","Church or school"');
  });

  it("refuses anyone not signed in, before reading anything", async () => {
    signedIn = false;
    expect((await get()).status).toBe(401);
    expect(statement).not.toHaveBeenCalled();
  });

  it("answers 503 when the statement cannot be read", async () => {
    statement.mockResolvedValue(null);
    expect((await get()).status).toBe(503);
  });
});
