import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

/** POST /api/join/s: a church signs up through a sharer's link. Stores, email and limits faked at their edges. */

const SHARER = { id: "s1", code: "SHARE234", name: "Ana", email: "ana@example.com", churchId: null, churchName: null, confirmed: true, createdAt: "x" };
const sharerCode = vi.fn();
vi.mock("@/lib/sharer-store", () => ({ sharerByCode: (...a: unknown[]) => sharerCode(...a) }));
const create = vi.fn();
const named = vi.fn();
vi.mock("@/lib/partner-store", () => ({ createPartner: (...a: unknown[]) => create(...a), churchesNamed: (...a: unknown[]) => named(...a) }));
const send = vi.fn();
let emailOn = true;
vi.mock("@/lib/email", () => ({ emailConfigured: () => emailOn, sendEmail: (...a: unknown[]) => send(...a), redactEmail: (e: string) => `${e[0]}***` }));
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

const DAY = 24 * 60 * 60_000;
const request = (body: unknown) => ({ headers: { get: () => "application/json" }, json: async () => body }) as unknown as NextRequest;
const post = async (body: unknown) => {
  const res = await POST(request(body));
  return { status: res.status, data: await res.json() };
};
const valid = { code: "share234", name: "Grace Church", contactName: "Pastor John", contactEmail: "pastor.john@church.example" };

beforeEach(() => {
  vi.clearAllMocks();
  blocked = null;
  emailOn = true;
  sharerCode.mockResolvedValue(SHARER);
  create.mockResolvedValue({ ok: true, id: "new-church", code: "CHURCH22" });
  send.mockResolvedValue({ sent: true, id: "e" });
  named.mockResolvedValue(0);
});

describe("POST /api/join/s", () => {
  it("saves a pending church with nothing above it, brought in by the sharer, and answers its family link", async () => {
    const { status, data } = await post(valid);
    expect(status).toBe(200);
    expect(sharerCode).toHaveBeenCalledWith("SHARE234");
    expect(create).toHaveBeenCalledWith({
      name: "Grace Church", countries: [], contactName: "Pastor John", contactEmail: "pastor.john@church.example",
      level: "church", parentId: null, status: "pending", broughtInBy: "s1",
    });
    expect(data).toMatchObject({ success: true, level: "church", link: expect.stringMatching(/\/c\/CHURCH22$/) });
  });

  it("emails the church its link naming the sharer, and asks Ray, never the sharer, to confirm", async () => {
    await post(valid);
    const [toContact, toRay] = send.mock.calls.map((c) => c[0]);
    expect(toContact.text).toContain("brought in by Ana");
    expect(toRay.to).toBe("ray@puen.example");
    expect(toRay.text).toContain("Please confirm it on that page");
    expect(send.mock.calls.map((c) => c[0].to)).not.toContain("ana@example.com");
  });

  it("has no form for an unknown or unconfirmed sharer, nor for a code that cannot be one", async () => {
    sharerCode.mockResolvedValueOnce("missing");
    expect((await post(valid)).status).toBe(404);
    expect((await post({ ...valid, code: "nope" })).status).toBe(404);
    sharerCode.mockResolvedValueOnce(null);
    expect((await post(valid)).status).toBe(503);
    expect(create).not.toHaveBeenCalled();
  });

  it("shares /join's limits and adds five a day per sharer link", async () => {
    await post(valid);
    expect(limit.mock.calls).toEqual([
      ["join-lookup:127.0.0.1", 60, 60_000],
      ["join:127.0.0.1", 10, 60 * 60_000],
      ["join-to:pastor.john@church.example", 3, DAY, { whenUnavailable: "refuse" }],
      ["join-sharer:SHARE234", 5, DAY, { whenUnavailable: "refuse" }],
      ["join-global", 200, DAY, { whenUnavailable: "refuse" }],
    ]);
    blocked = "join-sharer:";
    expect((await post(valid)).status).toBe(429);
  });

  it("answers a bot as if it worked, names a wrong field, and explains a duplicate", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    expect((await post({ ...valid, website: "spam" })).data).toEqual({ success: true });
    expect((await post({ ...valid, contactEmail: "" })).data.field).toBe("contactEmail");
    create.mockResolvedValueOnce({ ok: false, reason: "unavailable" });
    expect((await post(valid)).status).toBe(503);
  });

  it("tells Ray the sharer's link, a church name already in use, and a contact that is the sharer", async () => {
    named.mockResolvedValueOnce(1);
    await post({ ...valid, contactEmail: "ana@example.com" });
    const notice = send.mock.calls.map((c) => c[0]).find((m) => m.to === "ray@puen.example").text;
    expect(notice).toContain("sharer link SHARE234");
    expect(notice).toContain("a church with this name already exists");
    expect(notice).toContain("the church's contact email is the sharer's own");
  });

  it("still answers with the link when email is off or fails", async () => {
    emailOn = false;
    expect((await post(valid)).status).toBe(200);
    expect(send).not.toHaveBeenCalled();
    emailOn = true;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    send.mockRejectedValue(new Error("down"));
    expect((await post(valid)).data.link).toMatch(/\/c\/CHURCH22$/);
  });
});
