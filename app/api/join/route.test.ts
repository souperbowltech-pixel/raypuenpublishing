import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";
import { createHash } from "node:crypto";

/**
 * POST /api/join with the store, email and rate limit faked at their edges.
 * The rules for a code and the fields are in lib/partner-signup.test.ts.
 */

const ID = "00000000-0000-4000-8000-000000000003";
const NEW_ID = "00000000-0000-4000-8000-000000000009";

const byCode = vi.fn();
const create = vi.fn();
vi.mock("@/lib/partner-store", () => ({
  partnerByCode: (...a: unknown[]) => byCode(...a),
  createPartner: (...a: unknown[]) => create(...a),
}));

const send = vi.fn();
let emailOn = true;
vi.mock("@/lib/email", () => ({
  emailConfigured: () => emailOn,
  sendEmail: (...a: unknown[]) => send(...a),
  redactEmail: (e: string) => `${e[0]}***`,
}));
vi.mock("@/lib/notifications", () => ({ approvalRecipient: () => "ray@puen.example" }));

let blocked: string | null = null;
const limit = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: (key: string, ...rest: unknown[]) => {
    limit(key, ...rest);
    return { ok: !(blocked && key.startsWith(blocked)), retryAfter: 60 };
  },
  clientIp: () => "127.0.0.1",
}));

const { POST } = await import("./route");

function request(body: unknown, throws = false): NextRequest {
  return {
    headers: { get: () => "application/json" },
    json: async () => {
      if (throws) throw new Error("bad json");
      return body;
    },
  } as unknown as NextRequest;
}

const DAY = 24 * 60 * 60_000;
const valid = { code: "abcd efgh", name: "Grace Church", contactName: "Pastor John", contactEmail: "pastor.john@church.example" };
const post = async (body: unknown) => {
  const res = await POST(request(body));
  return { status: res.status, headers: res.headers, data: await res.json() };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  blocked = null;
  emailOn = true;
  byCode.mockResolvedValue({ id: ID, name: "Southern California Conference", level: "conference", status: "confirmed", contactEmail: "office@socal.example" });
  create.mockResolvedValue({ ok: true, id: NEW_ID, code: "NEWCODE2" });
  send.mockResolvedValue({ sent: true, id: "email" });
});

describe("POST /api/join", () => {
  it("saves a church under the Conference whose link it is, as pending, and answers with its own link", async () => {
    const { status, data } = await post(valid);
    expect(status).toBe(200);
    expect(byCode).toHaveBeenCalledWith("ABCDEFGH");
    expect(create).toHaveBeenCalledWith({
      name: "Grace Church", countries: [], contactName: "Pastor John", contactEmail: "pastor.john@church.example",
      level: "church", parentId: ID, status: "pending",
      confirm: { tokenHash: expect.stringMatching(/^[0-9a-f]{64}$/), expiresAt: expect.any(String) },
    });
    // A church's own link is its family link, with its handbill.
    expect(data).toEqual({
      success: true, name: "Grace Church", level: "church", link: expect.stringMatching(/\/c\/NEWCODE2$/),
      handbill: expect.stringMatching(/\/api\/handbill\/NEWCODE2\?layout=single&ink=color$/),
    });
    // The body above's address is used only for its email, never answered.
    expect(JSON.stringify(data)).not.toContain("office@socal.example");
  });

  it("gives a Conference its sign up link for churches, with no handbill", async () => {
    byCode.mockResolvedValue({ id: ID, name: "Pacific Union", level: "union", status: "confirmed", contactEmail: null });
    const { data } = await post({ ...valid, name: "Southern California Conference" });
    expect(data.link).toMatch(/\/join\/NEWCODE2$/);
    expect(data).not.toHaveProperty("handbill");
  });

  it("never lets the visitor choose the level or the parent", async () => {
    byCode.mockResolvedValue({ id: ID, name: "Pacific Union", level: "union" });
    await post({ ...valid, level: "division", parentId: "00000000-0000-4000-8000-000000000999", status: "confirmed" });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ level: "conference", parentId: ID, status: "pending" }));
  });

  it("emails the new link to the contact and a notice to Ray, each sent once per sign up", async () => {
    await post(valid);
    expect(send).toHaveBeenCalledTimes(3);
    const [toContact, toRay] = send.mock.calls.map((c) => c[0]);
    expect(toContact).toMatchObject({ to: "pastor.john@church.example", idempotencyKey: `join-link-${NEW_ID}` });
    // The free-text name never reaches a stranger's subject line.
    expect(toContact.subject).toBe("Your Puen Publishing church network link");
    expect(toContact.text).toContain("/c/NEWCODE2");
    expect(toContact.text).toContain("/api/handbill/NEWCODE2");
    expect(toRay).toMatchObject({ to: "ray@puen.example", replyTo: "pastor.john@church.example", idempotencyKey: `join-notice-${NEW_ID}` });
  });

  it("asks a confirmed body above to confirm, with a one-time link whose token is stored only as its hash", async () => {
    await post(valid);
    expect(limit).toHaveBeenCalledWith("join-confirm-to:office@socal.example", 10, DAY, { whenUnavailable: "refuse" });
    const toOwner = send.mock.calls.map((c) => c[0]).find((m) => m.to === "office@socal.example");
    // A doubt about the newcomer reaches Ray, not the newcomer.
    expect(toOwner).toMatchObject({ subject: "Please confirm a new church network sign up", replyTo: "ray@puen.example", idempotencyKey: `join-confirm-${NEW_ID}` });
    const token = (toOwner.text as string).match(/\/confirm\/(CF-[A-Za-z0-9_-]{43})/)?.[1];
    expect(token).toBeDefined();
    const saved = create.mock.calls[0][0].confirm.tokenHash as string;
    expect(saved).not.toContain(token!);
    expect(saved).toBe(createHash("sha256").update(token!).digest("hex"));
    const toRay = send.mock.calls.map((c) => c[0]).find((m) => m.to === "ray@puen.example");
    expect(toRay.text).toContain("was emailed to confirm it");
  });

  it("leaves the confirm to Ray when the body above is pending or has no address", async () => {
    for (const owner of [
      { id: ID, name: "New Conference", level: "conference", status: "pending", contactEmail: "office@new.example" },
      { id: ID, name: "Quiet Conference", level: "conference", status: "confirmed", contactEmail: null },
    ]) {
      send.mockClear();
      byCode.mockResolvedValue(owner);
      expect((await post(valid)).status).toBe(200);
      const recipients = send.mock.calls.map((c) => c[0].to);
      expect(recipients).toEqual(["pastor.john@church.example", "ray@puen.example"]);
      expect(send.mock.calls[1][0].text).toContain("Please confirm it on that page");
      // Nobody will hold a token, so none is made.
      expect(create.mock.calls.at(-1)![0]).not.toHaveProperty("confirm");
    }
  });

  it("falls back to Ray, without refusing the sign up, once the body above has had enough requests today", async () => {
    blocked = "join-confirm-to:";
    const { status } = await post(valid);
    expect(status).toBe(200);
    expect(send.mock.calls.map((c) => c[0].to)).toEqual(["pastor.john@church.example", "ray@puen.example"]);
    expect(create.mock.calls[0][0]).not.toHaveProperty("confirm");
  });

  it("makes no token when email is not set up", async () => {
    emailOn = false;
    await post(valid);
    expect(create.mock.calls[0][0]).not.toHaveProperty("confirm");
  });

  it("still answers with the link when an email fails or throws, without logging the address", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    send.mockResolvedValueOnce({ sent: false, reason: "rejected" }).mockRejectedValueOnce(new Error("down")).mockRejectedValueOnce(new Error("down"));
    const { status, data } = await post(valid);
    expect(status).toBe(200);
    expect(data.link).toMatch(/NEWCODE2$/);
    expect(warn).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("pastor.john@church.example");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("office@socal.example");
  });

  it("sends no email when email is not set up, and still succeeds", async () => {
    emailOn = false;
    expect((await post(valid)).status).toBe(200);
    expect(send).not.toHaveBeenCalled();
  });

  it("answers a bot as if it worked, and saves nothing", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const { status, data } = await post({ ...valid, website: "spam.example" });
    expect(status).toBe(200);
    expect(data).toEqual({ success: true });
    expect(byCode).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    info.mockRestore();
  });

  it("answers 404 for a code that cannot be one, without asking the database", async () => {
    expect((await post({ ...valid, code: "short" })).status).toBe(404);
    expect((await post({ ...valid, code: undefined })).status).toBe(404);
    expect(byCode).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown code and for a church's own code", async () => {
    byCode.mockResolvedValueOnce("missing");
    expect((await post(valid)).status).toBe(404);
    byCode.mockResolvedValueOnce({ id: ID, name: "Grace Church", level: "church" });
    const church = await post(valid);
    expect(church.status).toBe(404);
    expect(church.data.error).toContain("for families");
    expect(create).not.toHaveBeenCalled();
  });

  it("answers 503 when the link cannot be looked up", async () => {
    byCode.mockResolvedValue(null);
    expect((await post(valid)).status).toBe(503);
  });

  it("answers 400 naming the field, before counting the sign up", async () => {
    for (const [over, field] of [
      [{ name: "" }, "name"],
      [{ contactName: "" }, "contactName"],
      [{ contactEmail: "nope" }, "contactEmail"],
      [{ countries: "US" }, "countries"],
    ] as const) {
      const { status, data } = await post({ ...valid, ...over });
      expect(status).toBe(400);
      expect(data.field).toBe(field);
    }
    // Only the lookup count: a typo must not use up a sign up allowance.
    expect(new Set(limit.mock.calls.map((c) => c[0]))).toEqual(new Set(["join-lookup:127.0.0.1"]));
    expect(create).not.toHaveBeenCalled();
  });

  it("answers 400 for a body that is not a JSON object", async () => {
    expect((await POST(request(null, true))).status).toBe(400);
    expect((await post(["x"])).status).toBe(400);
    expect((await post("x")).status).toBe(400);
  });

  it("counts link lookups per connection before asking the database", async () => {
    blocked = "join-lookup:";
    expect((await post(valid)).status).toBe(429);
    expect(byCode).not.toHaveBeenCalled();
  });

  it("checks every limit in order on a sign up, the ones guarding email refusing when they cannot be checked", async () => {
    await post(valid);
    expect(limit.mock.calls).toEqual([
      ["join-lookup:127.0.0.1", 60, 60_000],
      ["join:127.0.0.1", 10, 60 * 60_000],
      ["join-to:pastor.john@church.example", 3, DAY, { whenUnavailable: "refuse" }],
      ["join-code:ABCDEFGH", 50, DAY, { whenUnavailable: "refuse" }],
      ["join-global", 200, DAY, { whenUnavailable: "refuse" }],
      ["join-confirm-to:office@socal.example", 10, DAY, { whenUnavailable: "refuse" }],
    ]);
  });

  it("limits sign ups per connection, and does not use up the later counts when that limit is hit", async () => {
    blocked = "join:";
    const { status, headers } = await post(valid);
    expect(status).toBe(429);
    expect(headers.get("Retry-After")).toBe("60");
    expect(limit.mock.calls.map((c) => c[0])).toEqual(["join-lookup:127.0.0.1", "join:127.0.0.1"]);
    expect(create).not.toHaveBeenCalled();
  });

  for (const key of ["join-to:", "join-code:", "join-global"]) {
    it(`refuses a sign up once the ${key} limit is reached, and sends nothing`, async () => {
      blocked = key;
      expect((await post(valid)).status).toBe(429);
      expect(create).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    });
  }

  it("lets a pending body's link carry only a few sign ups, so a leaked link cannot grow a tree", async () => {
    byCode.mockResolvedValue({ id: ID, name: "New Conference", level: "conference", status: "pending" });
    expect((await post(valid)).status).toBe(200);
    expect(limit).toHaveBeenCalledWith("join-code:ABCDEFGH", 5, DAY, { whenUnavailable: "refuse" });
  });

  it("answers 409 on the name field for a name already under that Conference", async () => {
    create.mockResolvedValue({ ok: false, reason: "duplicate" });
    const { status, data } = await post(valid);
    expect(status).toBe(409);
    expect(data.field).toBe("name");
    expect(data.error).toContain("already registered here");
    expect(data.error).not.toContain("Southern California Conference");
    expect(send).not.toHaveBeenCalled();
  });

  it("answers 404 when the link's owner was removed meanwhile, and 503 when saving fails", async () => {
    create.mockResolvedValueOnce({ ok: false, reason: "parent-missing" });
    expect((await post(valid)).status).toBe(404);
    create.mockResolvedValueOnce({ ok: false, reason: "unavailable" });
    expect((await post(valid)).status).toBe(503);
    create.mockResolvedValueOnce({ ok: false, reason: "error" });
    expect((await post(valid)).status).toBe(503);
  });
});
