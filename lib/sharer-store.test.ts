import { describe, it, expect, vi, beforeEach } from "vitest";

/** The query builder is faked so these tests check what this module asks for and how it reads answers. */
const calls: { method: string; args: unknown[] }[] = [];
let answers: { data: unknown; error: unknown }[] = [];

function builder() {
  const chain: Record<string, unknown> = {};
  for (const method of ["from", "insert", "update", "select", "eq", "is", "not", "gt", "or", "order", "limit", "single", "maybeSingle"]) {
    chain[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return chain;
    };
  }
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(answers.shift() ?? { data: null, error: null }).then(resolve);
  return chain;
}

let dbConfigured = true;
vi.mock("@/lib/supabase", () => ({
  get supabase() {
    return dbConfigured ? builder() : null;
  },
}));

const store = await import("@/lib/sharer-store");

const church = { id: "c1", name: "Grace Church", level: "church" };
const row = (over: Record<string, unknown> = {}) => ({
  id: "00000000-0000-4000-8000-000000000005", code: "SHARE234", name: "Ana", email: "ana@example.com", partner_id: "c1",
  confirmed_at: null, created_at: "2026-12-18T10:00:00.123456+00:00", church, ...over,
});
const input = { name: "Ana", email: "ana@example.com", partnerId: "c1", tokenHash: "h".repeat(64), expiresAt: "2027-01-17T00:00:00.000Z" };
const args = (method: string) => calls.filter((c) => c.method === method).map((c) => c.args);
const EMAIL_CLASH = { code: "23505", message: 'duplicate key value violates unique constraint "sharers_email_key"' };

beforeEach(() => {
  calls.length = 0;
  answers = [];
  dbConfigured = true;
});

describe("startSharer", () => {
  it("saves a new sharer as pending with its confirm token and a fresh code", async () => {
    answers = [{ data: row(), error: null }];
    const result = await store.startSharer(input);
    expect(result).toEqual({ status: "pending", sharer: expect.objectContaining({ confirmed: false, churchId: "c1", churchName: "Grace Church" }) });
    const saved = args("insert")[0][0] as Record<string, unknown>;
    expect(saved).toMatchObject({ name: "Ana", email: "ana@example.com", partner_id: "c1", confirm_token_hash: "h".repeat(64) });
    expect(saved.code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/);
  });

  it("lets the inbox owner replace a pending sign up's name, so a stranger cannot fix it", async () => {
    answers = [{ data: null, error: EMAIL_CLASH }, { data: [row({ name: "Ana Real" })], error: null }];
    const result = await store.startSharer({ ...input, name: "Ana Real" });
    expect(result).toEqual({ status: "pending", sharer: expect.objectContaining({ name: "Ana Real" }) });
    expect(args("update")[0][0]).toMatchObject({ name: "Ana Real", confirm_token_hash: "h".repeat(64) });
    expect(args("is")).toEqual([["confirmed_at", null]]);
  });

  it("leaves a confirmed sharer as it is, and says it is confirmed", async () => {
    answers = [{ data: null, error: EMAIL_CLASH }, { data: [], error: null }, { data: row({ confirmed_at: "2026-12-18T11:00:00Z" }), error: null }];
    expect(await store.startSharer({ ...input, name: "Someone Else" })).toEqual({
      status: "confirmed", sharer: expect.objectContaining({ name: "Ana", confirmed: true }),
    });
  });

  it("tries once more after a code clash, and gives up on anything else", async () => {
    answers = [{ data: null, error: { code: "23505", message: "sharers_code_key" } }, { data: row(), error: null }];
    expect((await store.startSharer(input))?.status).toBe("pending");
    vi.spyOn(console, "error").mockImplementation(() => {});
    answers = [{ data: null, error: { code: "42P01", message: "relation sharers does not exist" } }];
    expect(await store.startSharer(input)).toBeNull();
    dbConfigured = false;
    expect(await store.startSharer(input)).toBeNull();
  });
});

describe("confirmSharer", () => {
  it("confirms by token in one conditional write that clears the token and skips expired ones", async () => {
    answers = [{ data: [row({ confirmed_at: "2026-12-18T11:00:00Z" })], error: null }];
    expect(await store.confirmSharer("h".repeat(64))).toMatchObject({ confirmed: true, code: "SHARE234" });
    expect(args("update")[0][0]).toMatchObject({ confirm_token_hash: null, confirm_expires_at: null });
    expect(args("eq")).toEqual([["confirm_token_hash", "h".repeat(64)]]);
    expect(args("is")).toEqual([["confirmed_at", null]]);
    expect(args("gt")[0][0]).toBe("confirm_expires_at");
  });

  it("says missing for a used, expired or unknown token, and null when it cannot be written", async () => {
    answers = [{ data: [], error: null }];
    expect(await store.confirmSharer("h".repeat(64))).toBe("missing");
    vi.spyOn(console, "error").mockImplementation(() => {});
    answers = [{ data: null, error: { code: "57014", message: "timeout" } }];
    expect(await store.confirmSharer("h".repeat(64))).toBeNull();
  });
});

describe("sharerByCode", () => {
  it("finds only a confirmed sharer, and drops a church that is no longer a church", async () => {
    answers = [{ data: row({ confirmed_at: "x", church: [{ id: "u1", name: "Pacific Union", level: "union" }] }), error: null }];
    expect(await store.sharerByCode("SHARE234")).toMatchObject({ churchId: null, churchName: null });
    expect(args("not")[0]).toEqual(["confirmed_at", "is", null]);
    answers = [{ data: null, error: null }];
    expect(await store.sharerByCode("SHARE234")).toBe("missing");
    vi.spyOn(console, "error").mockImplementation(() => {});
    answers = [{ data: null, error: { code: "57014", message: "timeout" } }];
    expect(await store.sharerByCode("SHARE234")).toBeNull();
  });
});

describe("listSharers", () => {
  it("reads a page of confirmed sharers with the church and the family count, and a cursor when there is more", async () => {
    const many = Array.from({ length: 51 }, (_, i) => ({ ...row({ confirmed_at: "x" }), id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, families: [{ count: 2 }], churches: [{ count: 1 }] }));
    answers = [{ data: many, error: null }];
    const page = await store.listSharers();
    expect(page?.rows).toHaveLength(50);
    expect(page?.rows[0]).toMatchObject({ churchName: "Grace Church", families: 2, churches: 1 });
    expect(String(args("select")[0][0])).toContain("churches:partners!partners_brought_in_by_fkey(count)");
    expect(page?.next).toBe(`${row().created_at}|${many[49].id}`);
  });

  it("counts no families as 0, starts after a valid cursor only, and is null on failure", async () => {
    answers = [{ data: [{ ...row({ confirmed_at: "x", church: null }), families: null }], error: null }, { data: [], error: null }];
    expect((await store.listSharers(`${row().created_at}|${row().id}`))?.rows[0]).toMatchObject({ families: 0, churches: 0, churchName: null });
    expect(args("or")).toHaveLength(1);
    await store.listSharers("nonsense");
    expect(args("or")).toHaveLength(1);
    vi.spyOn(console, "error").mockImplementation(() => {});
    answers = [{ data: null, error: { code: "57014", message: "timeout" } }];
    expect(await store.listSharers()).toBeNull();
  });
});
