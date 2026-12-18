import { describe, it, expect, vi, beforeEach } from "vitest";

/** creditStatement with the database's rpc faked. */
let answers: { data: unknown; error: unknown }[] = [];
let answer: { data: unknown; error: unknown } = { data: [], error: null };
const range = vi.fn(async () => answers.shift() ?? answer);
const rpc = vi.fn(() => ({ range }));
let configured = true;
vi.mock("@/lib/supabase", () => ({ get supabase() { return configured ? { rpc } : null; } }));

const { creditStatement } = await import("@/lib/statement-store");

beforeEach(() => {
  rpc.mockClear();
  range.mockClear();
  answers = [];
  configured = true;
  answer = { data: [], error: null };
});

describe("creditStatement", () => {
  it("asks for the range and reads the large numbers PostgREST sends as text", async () => {
    answer = { data: [{ kind: "church", partner_id: "c1", sharer_id: null, name: "Grace", email: null, orders: "2", books: "3", owed_cents: "750", unpriced_books: 0 }], error: null };
    expect(await creditStatement("a", "b")).toEqual([
      { kind: "church", partnerId: "c1", sharerId: null, name: "Grace", email: null, orders: 2, books: 3, owedCents: 750, unpricedBooks: 0 },
    ]);
    expect(rpc).toHaveBeenCalledWith("credit_statement", { p_from: "a", p_to: "b" });
  });

  it("reads every page, so a large month is never cut short", async () => {
    const one = { kind: "church", partner_id: "c", sharer_id: null, name: "C", email: null, orders: 1, books: 1, owed_cents: 1, unpriced_books: 0 };
    answers = [{ data: Array(500).fill(one), error: null }, { data: [one], error: null }];
    expect(await creditStatement("a", "b")).toHaveLength(501);
    expect(range.mock.calls).toEqual([[0, 499], [500, 999]]);
  });

  it("refuses a statement with a total it cannot read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer = { data: [{ kind: "church", partner_id: "c", sharer_id: null, name: "C", email: null, orders: "x", books: 1, owed_cents: 1, unpriced_books: 0 }], error: null };
    expect(await creditStatement("a", "b")).toBeNull();
  });

  it("is null when the database cannot be read or is not set up", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer = { data: null, error: { code: "42883", message: "function credit_statement does not exist" } };
    expect(await creditStatement("a", "b")).toBeNull();
    configured = false;
    expect(await creditStatement("a", "b")).toBeNull();
  });
});
