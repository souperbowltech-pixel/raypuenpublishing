import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NewPartner } from "@/lib/partner-store";

/**
 * The query builder is faked so these tests check what this module does with
 * the database's answers: what it asks for, how rows are read, and that every
 * refusal becomes a reason the admin route can explain.
 */
const calls: { method: string; args: unknown[] }[] = [];
let answers: { data: unknown; error: unknown }[] = [];
let answer: { data: unknown; error: unknown } = { data: null, error: null };

function builder() {
  const chain: Record<string, unknown> = {};
  for (const method of ["from", "rpc", "insert", "update", "delete", "select", "eq", "gt", "ilike", "order", "limit", "single", "maybeSingle"]) {
    chain[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return chain;
    };
  }
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(answers.shift() ?? answer).then(resolve);
  return chain;
}

let dbConfigured = true;
vi.mock("@/lib/supabase", () => ({
  get supabase() {
    return dbConfigured ? builder() : null;
  },
}));

const store = await import("@/lib/partner-store");

const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
const dbRow = (i: number, over: Record<string, unknown> = {}) => ({
  id: id(i),
  name: `Church ${i}`,
  level: "church",
  parent_id: id(900),
  countries: [],
  contact_name: null,
  contact_email: null,
  created_at: "2026-12-14T10:00:00.123456+00:00",
  child_count: "0",
  sort_name: `church ${i}`,
  ...over,
});
const input: NewPartner = { name: "Grace Church", level: "church", parentId: id(900), countries: [], contactName: null, contactEmail: null };
const args = (method: string) => calls.filter((c) => c.method === method).map((c) => c.args);

beforeEach(() => {
  calls.length = 0;
  answers = [];
  answer = { data: null, error: null };
  dbConfigured = true;
});

describe("listPartners", () => {
  it("asks for one page under a parent and reads the child count the database sends as text", async () => {
    answer = { data: [dbRow(1, { level: "conference", child_count: "12" })], error: null };
    const page = await store.listPartners(id(900));
    expect(args("rpc")[0]).toEqual(["list_partners", { p_parent: id(900), p_after_name: null, p_after_id: null, p_limit: store.PARTNERS_PAGE_SIZE }]);
    expect(page?.rows[0]).toMatchObject({ id: id(1), level: "conference", parentId: id(900), childCount: 12 });
    expect(page?.next).toBeNull();
  });

  it("starts after the cursor, and offers the next page only when this one is full, keyed by the database's own lower-cased name", async () => {
    answer = { data: Array.from({ length: store.PARTNERS_PAGE_SIZE }, (_, i) => dbRow(i)), error: null };
    const page = await store.listPartners(null, `church 3|${id(3)}`);
    expect(args("rpc")[0][1]).toMatchObject({ p_parent: null, p_after_name: "church 3", p_after_id: id(3) });
    expect(page?.next).toBe(`church ${store.PARTNERS_PAGE_SIZE - 1}|${id(store.PARTNERS_PAGE_SIZE - 1)}`);
  });

  it("ignores a malformed cursor and drops a row with an unknown level", async () => {
    answer = { data: [dbRow(1), dbRow(2, { level: "region" })], error: null };
    const page = await store.listPartners(null, "garbage");
    expect(args("rpc")[0][1]).toMatchObject({ p_after_name: null, p_after_id: null });
    expect(page?.rows.map((r) => r.id)).toEqual([id(1)]);
  });

  it("returns null when the list cannot be read or no database is configured", async () => {
    answer = { data: null, error: { code: "42883", message: "function list_partners does not exist" } };
    expect(await store.listPartners(null)).toBeNull();
    dbConfigured = false;
    expect(await store.listPartners(null)).toBeNull();
  });
});

describe("partnerLine", () => {
  it("returns the line top first, as the database ordered it", async () => {
    answer = { data: [dbRow(1, { level: "general_conference", parent_id: null }), dbRow(2, { level: "division", parent_id: id(1), countries: ["US", "CA"] })], error: null };
    const line = await store.partnerLine(id(2));
    expect(args("rpc")[0]).toEqual(["partner_line", { p_id: id(2) }]);
    expect(line?.map((p) => p.level)).toEqual(["general_conference", "division"]);
    expect(line?.[1].countries).toEqual(["US", "CA"]);
  });

  it("is empty for a record that does not exist, and null when it cannot be read", async () => {
    answer = { data: [], error: null };
    expect(await store.partnerLine(id(5))).toEqual([]);
    answer = { data: null, error: { code: "57014", message: "timeout" } };
    expect(await store.partnerLine(id(5))).toBeNull();
  });
});

describe("searchPartners", () => {
  it("matches part of a name, taking LIKE wildcards in what was typed literally", async () => {
    answer = { data: [{ id: id(1), name: "100% Grace_Church", level: "church" }], error: null };
    const hits = await store.searchPartners("  100%  Grace_ ", "church");
    expect(args("ilike")[0]).toEqual(["name", "%100\\% Grace\\_%"]);
    expect(args("eq")[0]).toEqual(["level", "church"]);
    expect(args("limit")[0]).toEqual([store.SEARCH_LIMIT]);
    expect(hits).toEqual([{ id: id(1), name: "100% Grace_Church", level: "church" }]);
  });

  it("drops PostgREST's * wildcard and escapes backslashes", () => {
    expect(store.likePattern("a*b\\c")).toBe("%ab\\\\c%");
  });

  it("answers an empty search without asking the database, and null on failure", async () => {
    expect(await store.searchPartners("   ")).toEqual([]);
    expect(calls).toHaveLength(0);
    answer = { data: null, error: { code: "57014", message: "timeout" } };
    expect(await store.searchPartners("grace")).toBeNull();
  });
});

describe("partnerLevel", () => {
  it("reads one record's level, or says it is missing, or null when it cannot be read", async () => {
    answer = { data: { level: "union" }, error: null };
    expect(await store.partnerLevel(id(1))).toBe("union");
    answer = { data: null, error: null };
    expect(await store.partnerLevel(id(1))).toBe("missing");
    answer = { data: null, error: { code: "57014", message: "timeout" } };
    expect(await store.partnerLevel(id(1))).toBeNull();
  });
});

describe("rows", () => {
  it("reads the code and status, and treats a row from before migration 20261216 as confirmed with no code", async () => {
    answer = { data: [dbRow(1, { code: "ABCDEFGH", status: "pending" }), dbRow(2)], error: null };
    const page = await store.listPartners(id(900));
    expect(page?.rows[0]).toMatchObject({ code: "ABCDEFGH", status: "pending" });
    expect(page?.rows[1]).toMatchObject({ code: "", status: "confirmed" });
  });
});

describe("partnerByCode", () => {
  it("finds the link's owner by its code, with the address the confirm request goes to", async () => {
    answer = { data: { id: id(3), name: "Pacific Union", level: "union", status: "pending", contact_email: "office@union.example" }, error: null };
    expect(await store.partnerByCode("ABCDEFGH")).toEqual({
      id: id(3), name: "Pacific Union", level: "union", status: "pending", contactEmail: "office@union.example",
    });
    expect(args("select")[0][0]).toBe("id, name, level, status, contact_email, confirmed_at");
    expect(args("eq")[0]).toEqual(["code", "ABCDEFGH"]);
  });

  it("says missing for an unknown code and null when the database cannot be read", async () => {
    answer = { data: null, error: null };
    expect(await store.partnerByCode("ABCDEFGH")).toBe("missing");
    answer = { data: null, error: { code: "57014", message: "timeout" } };
    expect(await store.partnerByCode("ABCDEFGH")).toBeNull();
    dbConfigured = false;
    expect(await store.partnerByCode("ABCDEFGH")).toBeNull();
    dbConfigured = true;
  });
});

describe("standInFor", () => {
  it("names the confirmed sharer who brought the church in", async () => {
    answer = { data: { brought_in_by: "s9", sharer: { id: "s9", email: "bringer@example.com", confirmed_at: "x" } }, error: null };
    expect(await store.standInFor(id(5))).toEqual({ sharerId: "s9", email: "bringer@example.com" });
    expect(args("eq")[0]).toEqual(["id", id(5)]);
  });

  it("says none for no bringer or an unconfirmed one, and null when it cannot be read", async () => {
    answer = { data: { brought_in_by: null, sharer: null }, error: null };
    expect(await store.standInFor(id(5))).toBe("none");
    answer = { data: { brought_in_by: "s9", sharer: [{ id: "s9", email: "b@x.co", confirmed_at: null }] }, error: null };
    expect(await store.standInFor(id(5))).toBe("none");
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer = { data: null, error: { code: "57014", message: "timeout" } };
    expect(await store.standInFor(id(5))).toBeNull();
  });

  it("reads nobody, not a failure, before the migration adds the column", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    answer = { data: null, error: { code: "42703", message: "column brought_in_by does not exist" } };
    expect(await store.standInFor(id(5))).toBe("none");
    answer = { data: null, error: { code: "PGRST200", message: "no relationship" } };
    expect(await store.standInFor(id(5))).toBe("none");
  });

  it("counts churches by name, case aside, anywhere in the network", async () => {
    answer = { data: null, error: null, count: 2 } as never;
    expect(await store.churchesNamed("Grace_Church")).toBe(2);
    expect(args("ilike")[0]).toEqual(["name", "Grace\\_Church"]);
  });
});

describe("pendingByToken", () => {
  it("finds an unexpired pending body by the token's hash, with the name of the body above", async () => {
    answers = [
      { data: { name: "Grace Church", level: "church", parent_id: id(900) }, error: null },
      { data: { name: "Southern California Conference" }, error: null },
    ];
    expect(await store.pendingByToken("h".repeat(64))).toEqual({ name: "Grace Church", level: "church", parentName: "Southern California Conference" });
    expect(args("eq")).toEqual([["confirm_token_hash", "h".repeat(64)], ["status", "pending"], ["id", id(900)]]);
    expect(args("gt")[0][0]).toBe("confirm_expires_at");
  });

  it("says missing for an unknown, used or expired token, and null when the database cannot be read", async () => {
    answer = { data: null, error: null };
    expect(await store.pendingByToken("h".repeat(64))).toBe("missing");
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer = { data: null, error: { code: "57014", message: "timeout" } };
    expect(await store.pendingByToken("h".repeat(64))).toBeNull();
    answers = [{ data: { name: "Grace Church", level: "church", parent_id: id(900) }, error: null }, { data: null, error: { code: "57014", message: "t" } }];
    expect(await store.pendingByToken("h".repeat(64))).toBeNull();
  });
});

describe("confirmPartner", () => {
  it("confirms by token in one conditional write that also clears the token and skips expired ones", async () => {
    answer = { data: [{ id: id(5) }], error: null };
    expect(await store.confirmPartner({ tokenHash: "h".repeat(64) })).toBe("confirmed");
    expect(args("update")[0][0]).toMatchObject({ status: "confirmed", confirm_token_hash: null, confirm_expires_at: null });
    expect(args("eq")).toEqual([["status", "pending"], ["confirm_token_hash", "h".repeat(64)]]);
    expect(args("gt")[0][0]).toBe("confirm_expires_at");
    expect(args("select")[0][0]).toBe("id");
  });

  it("says missing for a token that matched nothing (used, expired or unknown)", async () => {
    answer = { data: [], error: null };
    expect(await store.confirmPartner({ tokenHash: "h".repeat(64) })).toBe("missing");
  });

  it("confirms by id for Ray, and tells already confirmed from removed", async () => {
    answer = { data: [{ id: id(5) }], error: null };
    expect(await store.confirmPartner({ id: id(5) })).toBe("confirmed");
    expect(args("eq")).toEqual([["status", "pending"], ["id", id(5)]]);
    // Ray can confirm one whose emailed link has expired.
    expect(args("gt")).toEqual([]);
    answers = [{ data: [], error: null }, { data: { level: "church" }, error: null }];
    expect(await store.confirmPartner({ id: id(5) })).toBe("already");
    answers = [{ data: [], error: null }, { data: null, error: null }];
    expect(await store.confirmPartner({ id: id(5) })).toBe("missing");
  });

  it("says unavailable when the database refuses or is not set up", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer = { data: null, error: { code: "42703", message: "column confirm_token_hash does not exist" } };
    expect(await store.confirmPartner({ id: id(5) })).toBe("unavailable");
    dbConfigured = false;
    expect(await store.confirmPartner({ id: id(5) })).toBe("unavailable");
    dbConfigured = true;
  });
});

describe("createPartner", () => {
  it("saves the row with a fresh code in the database's format", async () => {
    answer = { data: { id: id(7) }, error: null };
    const result = await store.createPartner(input);
    const row = args("insert")[0][0] as Record<string, unknown>;
    expect(row).toMatchObject({ name: "Grace Church", level: "church", parent_id: id(900), countries: [], contact_name: null, contact_email: null });
    expect(row.code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/);
    // The code that was saved is the one handed back, so a sign up can show its link at once.
    expect(result).toEqual({ ok: true, id: id(7), code: row.code });
    // Ray's own entries leave status to the database's default (confirmed).
    expect(row).not.toHaveProperty("status");
  });

  it("saves a pending sign up's confirm token hash and expiry, but never on Ray's own entries", async () => {
    answer = { data: { id: id(7) }, error: null };
    const confirm = { tokenHash: "h".repeat(64), expiresAt: "2027-01-17T00:00:00.000Z" };
    await store.createPartner({ ...input, status: "pending", confirm });
    expect(args("insert")[0][0]).toMatchObject({ status: "pending", confirm_token_hash: "h".repeat(64), confirm_expires_at: confirm.expiresAt });
    await store.createPartner({ ...input, confirm });
    expect(args("insert")[1][0]).not.toHaveProperty("confirm_token_hash");
  });

  it("records the sharer who brought a church in", async () => {
    answer = { data: { id: id(7) }, error: null };
    await store.createPartner({ ...input, parentId: null, status: "pending", broughtInBy: "s9" });
    expect(args("insert")[0][0]).toMatchObject({ brought_in_by: "s9", parent_id: null, status: "pending" });
    await store.createPartner(input);
    expect(args("insert")[1][0]).not.toHaveProperty("brought_in_by");
  });

  it("never calls a missing status column (migration not run) a duplicate", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer = { data: null, error: { code: "PGRST204", message: "Could not find the 'status' column of 'partners'" } };
    expect(await store.createPartner({ ...input, status: "pending" })).toEqual({ ok: false, reason: "unavailable" });
    answer = { data: null, error: { code: "42703", message: "column status does not exist" } };
    expect(await store.createPartner({ ...input, status: "pending" })).toEqual({ ok: false, reason: "error" });
  });

  it("saves a sign up through a link as pending", async () => {
    answer = { data: { id: id(7) }, error: null };
    await store.createPartner({ ...input, status: "pending" });
    expect(args("insert")[0][0]).toMatchObject({ status: "pending" });
  });

  it("tries once more with a new code when the random code clashes", async () => {
    answers = [
      { data: null, error: { code: "23505", message: 'duplicate key value violates unique constraint "partners_code_key"' } },
      { data: { id: id(8) }, error: null },
    ];
    const result = await store.createPartner(input);
    const [first, second] = args("insert").map((a) => (a[0] as { code: string }).code);
    expect(first).not.toBe(second);
    expect(result).toEqual({ ok: true, id: id(8), code: second });
  });

  it("gives up after a second clash, without calling it a duplicate name", async () => {
    answer = { data: null, error: { code: "23505", message: 'duplicate key value violates unique constraint "partners_code_key"' } };
    expect(await store.createPartner(input)).toEqual({ ok: false, reason: "error" });
    expect(args("insert")).toHaveLength(2);
  });

  it("turns each refusal into a reason the route can explain", async () => {
    const cases: [unknown, string][] = [
      [{ code: "23505", message: 'duplicate key value violates unique constraint "partners_unique_name"' }, "duplicate"],
      [{ code: "23503", message: "violates foreign key constraint" }, "parent-missing"],
      [{ code: "P0001", message: "partner_parent_level" }, "parent-level"],
      [{ code: "42P01", message: 'relation "public.partners" does not exist' }, "unavailable"],
      [{ code: "PGRST205", message: "Could not find the table" }, "unavailable"],
      [{ code: "XX000", message: "internal" }, "error"],
    ];
    for (const [error, reason] of cases) {
      answers = [{ data: null, error }];
      expect(await store.createPartner(input)).toEqual({ ok: false, reason });
    }
    expect(args("insert")).toHaveLength(cases.length);
  });

  it("is unavailable with no database configured", async () => {
    dbConfigured = false;
    expect(await store.createPartner(input)).toEqual({ ok: false, reason: "unavailable" });
  });
});

describe("updatePartner", () => {
  const fields = { name: "Grace Church", countries: [], contactName: "Pastor John", contactEmail: null };

  it("changes the details and the body above, never the level or the code", async () => {
    answer = { data: [{ id: id(1) }], error: null };
    expect(await store.updatePartner(id(1), fields, id(901))).toEqual({ ok: true });
    const patch = args("update")[0][0] as Record<string, unknown>;
    expect(patch).toEqual({ name: "Grace Church", countries: [], contact_name: "Pastor John", contact_email: null, parent_id: id(901) });
    expect(args("eq")[0]).toEqual(["id", id(1)]);
  });

  it("reports a record that is gone, and a move to the wrong level", async () => {
    answer = { data: [], error: null };
    expect(await store.updatePartner(id(1), fields, null)).toEqual({ ok: false, reason: "not-found" });
    answer = { data: null, error: { code: "P0001", message: "partner_parent_level" } };
    expect(await store.updatePartner(id(1), fields, id(2))).toEqual({ ok: false, reason: "parent-level" });
  });
});

describe("logging", () => {
  it("never writes a contact email to the log, whatever fails", async () => {
    const logged: unknown[][] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => { logged.push(a); });
    const email = "pastor.john@church.example";
    answer = { data: null, error: { code: "23514", message: 'new row for relation "partners" violates check constraint' } };
    await store.createPartner({ ...input, contactEmail: email });
    await store.updatePartner(id(1), { name: "Grace Church", countries: [], contactName: null, contactEmail: email }, null);
    await store.searchPartners(email);
    spy.mockRestore();
    expect(logged.length).toBe(3);
    expect(JSON.stringify(logged)).not.toContain(email);
  });
});

describe("deletePartner", () => {
  it("removes a record, and reads a foreign key refusal as bodies still under it", async () => {
    answer = { data: [{ id: id(1) }], error: null };
    expect(await store.deletePartner(id(1))).toEqual({ ok: true });
    answer = { data: null, error: { code: "23503", message: "violates foreign key constraint" } };
    expect(await store.deletePartner(id(1))).toEqual({ ok: false, reason: "has-children" });
    answer = { data: [], error: null };
    expect(await store.deletePartner(id(1))).toEqual({ ok: false, reason: "not-found" });
  });
});
