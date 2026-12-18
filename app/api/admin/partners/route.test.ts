import { NextRequest } from "next/server";
import { beforeEach, describe, it, expect, vi } from "vitest";

let signedIn = false;
let allowed = true;
vi.mock("@/lib/admin-auth", () => ({ ADMIN_COOKIE: "admin", adminConfigured: () => true, isAdminCookie: () => signedIn }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => ({ ok: allowed, retryAfter: 30 }), clientIp: () => "test-ip" }));
vi.mock("@/lib/supabase", () => ({ supabase: null }));

const store = await import("@/lib/partner-store");
const credits = await import("@/lib/credit-store");
const create = vi.spyOn(store, "createPartner");
const update = vi.spyOn(store, "updatePartner");
const remove = vi.spyOn(store, "deletePartner");
const level = vi.spyOn(store, "partnerLevel");
const search = vi.spyOn(store, "searchPartners");
const confirm = vi.spyOn(store, "confirmPartner");
const { POST } = await import("./route");

const url = "https://books.example/api/admin/partners";
const ID = "8f14e45f-ceea-4e6b-a1a8-7b9d2b5c1e01";
const PARENT = "11111111-2222-4333-8444-555555555555";

function post(body: unknown, type = "application/json") {
  return POST(new NextRequest(url, { method: "POST", headers: { "content-type": type }, body: typeof body === "string" ? body : JSON.stringify(body) }));
}

beforeEach(() => {
  signedIn = true;
  allowed = true;
  create.mockReset().mockResolvedValue({ ok: true, id: ID, code: "ABCDEFGH" });
  update.mockReset().mockResolvedValue({ ok: true });
  remove.mockReset().mockResolvedValue({ ok: true });
  level.mockReset().mockResolvedValue("church");
  search.mockReset().mockResolvedValue([]);
  confirm.mockReset().mockResolvedValue("confirmed");
});

const writes = () => create.mock.calls.length + update.mock.calls.length + remove.mock.calls.length + level.mock.calls.length + search.mock.calls.length;

describe("POST /api/admin/partners: the admin checks come first", () => {
  it("refuses anyone not signed in, before touching the store", async () => {
    signedIn = false;
    expect((await post({ action: "create", level: "church", name: "Grace Church" })).status).toBe(401);
    expect(writes()).toBe(0);
  });

  it("enforces the rate limit, refuses a body that is not JSON, and an unknown action", async () => {
    allowed = false;
    expect((await post({ action: "delete", id: ID })).status).toBe(429);
    allowed = true;
    expect((await post("action=delete", "application/x-www-form-urlencoded")).status).toBe(415);
    expect((await post({ action: "rename" })).status).toBe(400);
    expect(writes()).toBe(0);
  });
});

describe("create", () => {
  it("adds a body under its parent and answers its id", async () => {
    const res = await post({ action: "create", level: "conference", parentId: PARENT.toUpperCase(), name: " Southern California Conference ", contactEmail: "Office@Conf.Example" });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: ID });
    expect(create).toHaveBeenCalledWith({
      name: "Southern California Conference", level: "conference", parentId: PARENT,
      countries: [], contactName: null, contactEmail: "office@conf.example",
    });
  });

  it("adds a Division with its countries, and a church with nothing above it", async () => {
    await post({ action: "create", level: "division", parentId: PARENT, name: "North American Division", countries: "US, CA" });
    expect(create.mock.calls[0][0]).toMatchObject({ countries: ["US", "CA"] });
    expect((await post({ action: "create", level: "church", parentId: null, name: "Community Bible Church" })).status).toBe(201);
  });

  it("names the field that is wrong, without saving", async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ level: "region", name: "X Church" }, "level"],
      [{ level: "union", parentId: "not-an-id", name: "Pacific Union" }, "parentId"],
      [{ level: "union", parentId: null, name: "Pacific Union" }, "parentId"],
      [{ level: "general_conference", parentId: PARENT, name: "General Conference" }, "parentId"],
      [{ level: "church", parentId: PARENT, name: "" }, "name"],
      [{ level: "union", parentId: PARENT, name: "Pacific Union", countries: "US" }, "countries"],
      [{ level: "church", parentId: PARENT, name: "Grace Church", contactEmail: "nope" }, "contactEmail"],
    ];
    for (const [body, field] of cases) {
      const res = await post({ action: "create", ...body });
      expect(res.status).toBe(400);
      expect((await res.json()).field).toBe(field);
    }
    expect(create).not.toHaveBeenCalled();
  });

  it("explains each refusal from the database", async () => {
    const cases: [string, number, string | undefined][] = [
      ["duplicate", 409, "name"],
      ["parent-level", 409, "parentId"],
      ["parent-missing", 409, "parentId"],
      ["unavailable", 503, undefined],
      ["error", 500, undefined],
    ];
    for (const [reason, status, field] of cases) {
      create.mockResolvedValueOnce({ ok: false, reason: reason as never });
      const res = await post({ action: "create", level: "conference", parentId: PARENT, name: "Southern California Conference" });
      expect(res.status).toBe(status);
      const body = await res.json();
      expect(body.field).toBe(field);
      expect(typeof body.error).toBe("string");
    }
  });

  it("says which level a body must sit under when the parent is the wrong kind", async () => {
    create.mockResolvedValueOnce({ ok: false, reason: "parent-level" });
    const res = await post({ action: "create", level: "conference", parentId: PARENT, name: "Southern California Conference" });
    expect((await res.json()).error).toBe("A Conference must sit under a Union.");
  });
});

describe("update", () => {
  it("reads the level first, then saves details and the new place", async () => {
    level.mockResolvedValueOnce("division");
    const res = await post({ action: "update", id: ID, parentId: PARENT, name: "North American Division", countries: ["us", "ca"] });
    expect(res.status).toBe(200);
    expect(update).toHaveBeenCalledWith(ID, { name: "North American Division", countries: ["US", "CA"], contactName: null, contactEmail: null }, PARENT);
  });

  it("lets a church leave its Conference, but not a Conference its Union", async () => {
    expect((await post({ action: "update", id: ID, parentId: null, name: "Grace Church" })).status).toBe(200);
    level.mockResolvedValueOnce("conference");
    const res = await post({ action: "update", id: ID, parentId: null, name: "Southern California Conference" });
    expect(res.status).toBe(400);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("refuses a body under itself, a bad id, and a record that is gone", async () => {
    expect((await post({ action: "update", id: ID, parentId: ID, name: "Grace Church" })).status).toBe(400);
    expect((await post({ action: "update", id: "x", name: "Grace Church" })).status).toBe(400);
    level.mockResolvedValueOnce("missing");
    expect((await post({ action: "update", id: ID, parentId: null, name: "Grace Church" })).status).toBe(404);
    expect(update).not.toHaveBeenCalled();
  });

  it("refuses an edit that does not say where the body sits, so a church is never taken out of its Conference by accident", async () => {
    const res = await post({ action: "update", id: ID, name: "Grace Church" });
    expect(res.status).toBe(400);
    expect((await res.json()).field).toBe("parentId");
    expect(level).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("explains a refused move and a clashing name in the level's own terms", async () => {
    level.mockResolvedValue("union");
    update.mockResolvedValueOnce({ ok: false, reason: "parent-level" });
    let res = await post({ action: "update", id: ID, parentId: PARENT, name: "Pacific Union" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("A Union must sit under a Division.");
    update.mockResolvedValueOnce({ ok: false, reason: "duplicate" });
    res = await post({ action: "update", id: ID, parentId: PARENT, name: "Pacific Union" });
    expect(res.status).toBe(409);
    expect((await res.json()).field).toBe("name");
  });

  it("answers 503 when the level cannot be read", async () => {
    level.mockResolvedValueOnce(null);
    expect((await post({ action: "update", id: ID, parentId: null, name: "Grace Church" })).status).toBe(503);
    expect(update).not.toHaveBeenCalled();
  });
});

describe("delete", () => {
  it("removes a record with nothing under it", async () => {
    expect((await post({ action: "delete", id: ID })).status).toBe(200);
    expect(remove).toHaveBeenCalledWith(ID);
  });

  it("refuses one that still has bodies under it, and a bad id", async () => {
    remove.mockResolvedValueOnce({ ok: false, reason: "has-children" });
    const res = await post({ action: "delete", id: ID });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/Move or remove those first/);
    expect((await post({ action: "delete", id: 3 })).status).toBe(400);
  });

  it("answers 404 for a record already gone and 503 when the database is down", async () => {
    remove.mockResolvedValueOnce({ ok: false, reason: "not-found" });
    expect((await post({ action: "delete", id: ID })).status).toBe(404);
    remove.mockResolvedValueOnce({ ok: false, reason: "unavailable" });
    expect((await post({ action: "delete", id: ID })).status).toBe(503);
  });
});

describe("confirm", () => {
  it("confirms a pending body by its id", async () => {
    const res = await post({ action: "confirm", id: ID });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, already: false });
    expect(confirm).toHaveBeenCalledWith({ id: ID });
  });

  it("treats one already confirmed as done, and refuses a bad id, a removed body and a database outage", async () => {
    confirm.mockResolvedValueOnce("already");
    expect(await (await post({ action: "confirm", id: ID })).json()).toEqual({ ok: true, already: true });
    expect((await post({ action: "confirm", id: "nope" })).status).toBe(400);
    confirm.mockResolvedValueOnce("missing");
    expect((await post({ action: "confirm", id: ID })).status).toBe(404);
    confirm.mockResolvedValueOnce("unavailable");
    expect((await post({ action: "confirm", id: ID })).status).toBe(503);
  });

  it("refuses anyone not signed in", async () => {
    signedIn = false;
    expect((await post({ action: "confirm", id: ID })).status).toBe(401);
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe("rates", () => {
  it("saves all five rates from dollars, empty meaning not set", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const save = vi.spyOn(credits, "setRates").mockResolvedValue(true);
    const res = await post({ action: "rates", rates: { church: "2.50", conference: "0.5", union: "$0.10", top: "0.10", sharer: "" } });
    expect(res.status).toBe(200);
    expect(save).toHaveBeenCalledWith({ church: 250, conference: 50, union: 10, top: 10, sharer: null });
  });

  it("names the rate that is not a rate, and saves nothing", async () => {
    const save = vi.spyOn(credits, "setRates").mockResolvedValue(true);
    const res = await post({ action: "rates", rates: { church: "two", conference: "", union: "", top: "", sharer: "" } });
    expect(res.status).toBe(400);
    expect((await res.json()).field).toBe("church");
    expect((await post({ action: "rates", rates: "2.50" })).status).toBe(400);
    // A missing rate is refused, never saved as "not set".
    expect((await post({ action: "rates", rates: {} })).status).toBe(400);
    expect((await post({ action: "rates", rates: { church: "2.50" } })).status).toBe(400);
    expect(save).not.toHaveBeenCalled();
  });

  it("answers 503 when the rates cannot be saved, and 401 when not signed in", async () => {
    vi.spyOn(credits, "setRates").mockResolvedValue(false);
    const all = { church: "", conference: "", union: "", top: "", sharer: "" };
    expect((await post({ action: "rates", rates: all })).status).toBe(503);
    signedIn = false;
    expect((await post({ action: "rates", rates: all })).status).toBe(401);
  });
});

describe("search", () => {
  it("finds bodies of one level by part of a name", async () => {
    search.mockResolvedValueOnce([{ id: PARENT, name: "Pacific Union", level: "union" }]);
    const res = await post({ action: "search", query: "pacific", level: "union" });
    expect(await res.json()).toEqual({ hits: [{ id: PARENT, name: "Pacific Union", level: "union" }] });
    expect(search).toHaveBeenCalledWith("pacific", "union");
  });

  it("refuses a bad query or level, and answers 503 when the search fails", async () => {
    expect((await post({ action: "search", query: 5 })).status).toBe(400);
    expect((await post({ action: "search", query: "x", level: "region" })).status).toBe(400);
    search.mockResolvedValueOnce(null);
    expect((await post({ action: "search", query: "x" })).status).toBe(503);
  });

  it("never caches an answer", async () => {
    const res = await post({ action: "search", query: "x" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
