import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * The database is faked at the RPC boundary: these tests check what the store
 * asks for and how it treats every kind of answer. What the SQL itself does
 * (merge, dedupe, never re-send) is pinned by reading the migration below,
 * since the tests have no Postgres.
 */

const rpc = vi.fn();
let configured = true;
let serviceRole = true;
vi.mock("@/lib/supabase", () => ({
  get supabase() {
    return configured ? { rpc: (...a: unknown[]) => rpc(...a) } : null;
  },
  get usingServiceRole() {
    return serviceRole;
  },
}));

const store = await import("@/lib/ordering-notice-store");

const ID = "8f14e45f-ceea-4e6b-a1a8-7b9d2b5c1e01";
const ID2 = "9a14e45f-ceea-4e6b-a1a8-7b9d2b5c1e02";
const LEASE = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
const row = (over: Record<string, unknown> = {}) => ({
  id: ID, lease: LEASE, attempts: 1, email: "parent@example.com", firstName: "Jane",
  books: { "neighborhood-book-1": 2 }, ...over,
});

beforeEach(() => {
  rpc.mockReset();
  configured = true;
  serviceRole = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("prepareOrderingNotices", () => {
  it("returns how many are waiting", async () => {
    rpc.mockResolvedValue({ data: 12, error: null });
    expect(await store.prepareOrderingNotices()).toBe(12);
    expect(rpc).toHaveBeenCalledWith("prepare_ordering_notices");
  });

  it.each([
    [{ data: null, error: { code: "42P01" } }],
    [{ data: "12", error: null }],
    [{ data: -1, error: null }],
  ])("says it could not on %j", async (answer) => {
    rpc.mockResolvedValue(answer);
    expect(await store.prepareOrderingNotices()).toBeNull();
  });

  it("needs the service role, and survives a throw", async () => {
    serviceRole = false;
    expect(await store.prepareOrderingNotices()).toBeNull();
    serviceRole = true;
    rpc.mockRejectedValue(new Error("network"));
    expect(await store.prepareOrderingNotices()).toBeNull();
  });
});

describe("claimOrderingNotices", () => {
  it("claims at most 5 and returns well formed rows", async () => {
    rpc.mockResolvedValue({ data: [row(), row({ id: ID2, books: { "geezy-book-1": 1, "neighborhood-book-1": 3 } })], error: null });
    const claimed = await store.claimOrderingNotices();
    expect(rpc).toHaveBeenCalledWith("claim_ordering_notices", { p_limit: 5 });
    expect(claimed!.good).toHaveLength(2);
    expect(claimed!.good[1].books).toEqual({ "geezy-book-1": 1, "neighborhood-book-1": 3 });
    expect(claimed!.bad).toEqual([]);
  });

  it("leaves out a book the shop no longer sells but still names the rest", async () => {
    rpc.mockResolvedValue({ data: [row({ books: { "neighborhood-book-1": 1, "parents-guide": 2 } })], error: null });
    expect((await store.claimOrderingNotices())!.good[0].books).toEqual({ "neighborhood-book-1": 1 });
  });

  it.each([
    ["no email", { email: 3 }],
    ["a blank name", { firstName: "  " }],
    ["no books", { books: {} }],
    ["only books the shop does not sell", { books: { "parents-guide": 1 } }],
    ["too many copies", { books: { "neighborhood-book-1": 11 } }],
    ["books as a list", { books: ["neighborhood-book-1"] }],
    ["a prototype key only", { books: JSON.parse('{"__proto__": 1}') }],
  ])("hands back a row with %s as bad, and keeps the good ones", async (_label, over) => {
    rpc.mockResolvedValue({ data: [row(), row({ id: ID2, ...over })], error: null });
    const claimed = await store.claimOrderingNotices();
    expect(claimed!.good.map((n) => n.id)).toEqual([ID]);
    expect(claimed!.bad).toEqual([{ id: ID2, lease: LEASE }]);
  });

  it("drops a row that cannot even be finished, without failing the batch", async () => {
    rpc.mockResolvedValue({ data: [row(), row({ id: "x" }), null], error: null });
    expect(await store.claimOrderingNotices()).toEqual({ good: [store.toNotice(row())], bad: [] });
  });

  it("returns null on an error, a non list or no database", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "XX" } });
    expect(await store.claimOrderingNotices()).toBeNull();
    rpc.mockResolvedValue({ data: {}, error: null });
    expect(await store.claimOrderingNotices()).toBeNull();
    configured = false;
    expect(await store.claimOrderingNotices()).toBeNull();
  });
});

describe("finishOrderingNotice", () => {
  it("finishes the leased row and reports whether the database took it", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    expect(await store.finishOrderingNotice({ id: ID, lease: LEASE }, true, null)).toBe(true);
    expect(rpc).toHaveBeenCalledWith("finish_ordering_notice", { p_id: ID, p_lease: LEASE, p_sent: true, p_failure: null });
    rpc.mockResolvedValue({ data: false, error: null });
    expect(await store.finishOrderingNotice({ id: ID, lease: LEASE }, false, "timeout")).toBe(false);
    rpc.mockRejectedValue(new Error("down"));
    expect(await store.finishOrderingNotice({ id: ID, lease: LEASE }, true, null)).toBe(false);
  });
});

describe("orderingNoticeSummary and orderingNoticeProblems", () => {
  it("returns the four counts, or null when any is off", async () => {
    rpc.mockResolvedValue({ data: { waiting: 3, sent: 40, failed: 1, unknown: 2 }, error: null });
    expect(await store.orderingNoticeSummary()).toEqual({ waiting: 3, sent: 40, failed: 1, unknown: 2 });
    rpc.mockResolvedValue({ data: { waiting: 3, sent: 40, failed: 1 }, error: null });
    expect(await store.orderingNoticeSummary()).toBeNull();
    rpc.mockResolvedValue({ data: null, error: { code: "42883" } });
    expect(await store.orderingNoticeSummary()).toBeNull();
  });

  it("lists the addresses Ray must follow up, or null when the answer is off", async () => {
    rpc.mockResolvedValue({ data: [{ email: "a@example.com", reason: "rejected", attempts: 5 }, { email: "b@example.com", reason: "in-flight", attempts: 1 }], error: null });
    expect(await store.orderingNoticeProblems()).toEqual([
      { email: "a@example.com", reason: "rejected", attempts: 5 },
      { email: "b@example.com", reason: "in-flight", attempts: 1 },
    ]);
    expect(rpc).toHaveBeenCalledWith("ordering_notice_problems");
    rpc.mockResolvedValue({ data: [{ email: 4, reason: null, attempts: 5 }], error: null });
    expect(await store.orderingNoticeProblems()).toBeNull();
    rpc.mockResolvedValue({ data: null, error: { code: "XX" } });
    expect(await store.orderingNoticeProblems()).toBeNull();
  });
});

describe("the migration keeps the promises the email relies on", () => {
  const sql = fs.readFileSync(path.resolve("supabase/migrations/20261210_create_ordering_notices.sql"), "utf8");

  it("keeps one row per normalised email", () => {
    expect(sql).toMatch(/email text not null unique check \(email = lower\(trim\(email\)\)/);
    expect(sql).toContain("select lower(trim(email)) as email");
  });

  it("only ever rewrites a row that has never been tried, so a retry sends the same message", () => {
    expect(sql).toMatch(/on conflict \(email\) do update[\s\S]*?where public\.ordering_notices\.sent_at is null\s+and public\.ordering_notices\.attempts = 0\s+and public\.ordering_notices\.lease_token is null;/);
  });

  it("drops withdrawn parents before any attempt, and re-checks the lists when claiming", () => {
    expect(sql).toContain("where reserved_quantity is not null and revoked_at is null");
    expect(sql).toMatch(/delete from public\.ordering_notices o\s+where o\.sent_at is null and o\.attempts = 0 and o\.lease_token is null\s+and not exists/);
    expect(sql).toMatch(/claim_ordering_notices[\s\S]*?and exists \(select 1 from public\.ordering_notice_sources s where s\.email = o\.email\)/);
  });

  it("never claims a row whose last send did not report back", () => {
    expect(sql).toContain("attempts = attempts + 1, last_failure = 'in-flight'");
    expect(sql).toMatch(/claim_ordering_notices[\s\S]*?and coalesce\(o\.last_failure, ''\) <> 'in-flight'/);
  });

  it("only finishes a row under its own lease, caps batches at 5 and gives up after 5 attempts", () => {
    expect(sql).toContain("where id = p_id and lease_token = p_lease and sent_at is null");
    expect(sql).toContain("least(coalesce(p_limit, 5), 5)");
    expect(sql).toContain("attempts integer not null default 0 check (attempts between 0 and 5)");
    expect(sql).toContain("for update of o skip locked");
  });

  it("greets by the first name, never a full name", () => {
    expect(sql).toContain("split_part(trim(name), ' ', 1) as first_name");
    expect(sql).toContain("select distinct on (email) email, first_name");
  });

  it("is closed to the public keys", () => {
    expect(sql).toContain("revoke all on public.ordering_notices from anon, authenticated;");
    expect(sql).toContain("revoke all on public.ordering_notice_sources from anon, authenticated;");
    expect(sql).toMatch(/from public, anon, authenticated;/);
  });
});
