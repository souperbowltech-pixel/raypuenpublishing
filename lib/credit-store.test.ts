import { describe, it, expect, vi, beforeEach } from "vitest";

/** The query builder is faked so these tests check what this module asks for and how it reads answers. */
const calls: { method: string; args: unknown[] }[] = [];
let answers: { data?: unknown; error: unknown; count?: number | null }[] = [];

function builder() {
  const chain: Record<string, unknown> = {};
  for (const method of ["from", "select", "upsert", "eq", "neq", "order", "limit"]) {
    chain[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return chain;
    };
  }
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(answers.shift() ?? { data: null, error: null }).then(resolve);
  return chain;
}
let dbConfigured = true;
vi.mock("@/lib/supabase", () => ({ get supabase() { return dbConfigured ? builder() : null; } }));

const store = await import("@/lib/credit-store");
const args = (method: string) => calls.filter((c) => c.method === method).map((c) => c.args);

beforeEach(() => {
  calls.length = 0;
  answers = [];
  dbConfigured = true;
});

describe("rates", () => {
  it("reads every role, with any that is missing as not set", async () => {
    answers = [{ data: [{ role: "church", cents_per_copy: 250 }, { role: "sharer", cents_per_copy: null }, { role: "other", cents_per_copy: 1 }], error: null }];
    expect(await store.getRates()).toEqual({ church: 250, conference: null, union: null, top: null, sharer: null });
  });

  it("saves all five at once", async () => {
    answers = [{ error: null }];
    expect(await store.setRates({ church: 250, conference: 50, union: 10, top: 10, sharer: null })).toBe(true);
    expect((args("upsert")[0][0] as unknown[]).length).toBe(5);
    expect(args("upsert")[0][1]).toEqual({ onConflict: "role" });
  });

  it("is null or false when the database cannot be used", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answers = [{ data: null, error: { code: "42P01", message: "missing" } }, { error: { code: "57014", message: "timeout" } }];
    expect(await store.getRates()).toBeNull();
    expect(await store.setRates({ church: 1, conference: 1, union: 1, top: 1, sharer: 1 })).toBe(false);
    dbConfigured = false;
    expect(await store.getRates()).toBeNull();
  });
});

describe("credits", () => {
  it("saves one row per order and role, leaving a repeat as it was", async () => {
    answers = [{ error: null }];
    const credit = { role: "church" as const, partnerId: "c", sharerId: null, copies: 2, centsPerCopy: 250, amountCents: 500, saleNumber: null };
    expect(await store.insertCredits("cs_1", "US", [credit])).toBe(true);
    expect(args("upsert")[0][0]).toEqual([expect.objectContaining({ stripe_session_id: "cs_1", role: "church", partner_id: "c", amount_cents: 500, country: "US" })]);
    expect(args("upsert")[0][1]).toEqual({ onConflict: "stripe_session_id,role", ignoreDuplicates: true });
    expect(await store.insertCredits("cs_1", null, [])).toBe(true);
  });

  it("counts a sharer's earlier sales without this order", async () => {
    answers = [{ count: 2, error: null }];
    expect(await store.sharerSalesBefore("s1", "cs_1")).toBe(2);
    expect(args("eq")).toEqual([["role", "sharer"], ["sharer_id", "s1"]]);
    expect(args("neq")).toEqual([["stripe_session_id", "cs_1"]]);
  });

  it("lists the newest credits with who earned them", async () => {
    answers = [{ data: [
      { id: "1", created_at: "2026-12-18T00:00:00Z", role: "church", copies: 1, amount_cents: 250, sale_number: null, partner: { name: "Grace Church" }, sharer: null },
      { id: "2", created_at: "2026-12-18T00:00:00Z", role: "sharer", copies: 1, amount_cents: null, sale_number: 1, partner: null, sharer: [{ name: "Ana" }] },
    ], error: null }];
    expect((await store.recentCredits())?.map((r) => r.who)).toEqual(["Grace Church", "Ana"]);
  });
});
