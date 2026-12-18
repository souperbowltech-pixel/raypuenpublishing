import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** POST /api/share with the stores, email and rate limit faked at their edges. */

const SHARER = {
  id: "00000000-0000-4000-8000-000000000005", code: "SHARE234", name: "Ana", email: "ana@example.com",
  churchId: null, churchName: null, confirmed: false, createdAt: "2026-12-18T10:00:00Z",
};

const start = vi.fn();
vi.mock("@/lib/sharer-store", () => ({ startSharer: (...a: unknown[]) => start(...a) }));
const byCode = vi.fn();
vi.mock("@/lib/partner-store", () => ({ partnerByCode: (...a: unknown[]) => byCode(...a) }));
const send = vi.fn();
let emailOn = true;
vi.mock("@/lib/email", () => ({
  emailConfigured: () => emailOn,
  sendEmail: (...a: unknown[]) => send(...a),
  redactEmail: (e: string) => `${e[0]}***`,
}));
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
const post = async (body: unknown, cookie?: string) => {
  const res = await POST(new NextRequest("https://puenpublishing.com/api/share", {
    method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body),
  }));
  return { status: res.status, data: await res.json() };
};
const valid = { name: "Ana", email: "Ana@Example.com" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  blocked = null;
  emailOn = true;
  start.mockResolvedValue({ status: "pending", sharer: SHARER });
  byCode.mockResolvedValue({ id: "c1", name: "Grace Church", level: "church", status: "confirmed", contactEmail: null });
  send.mockResolvedValue({ sent: true, id: "e" });
});

describe("POST /api/share", () => {
  it("saves a new sign up as pending and emails a confirm link, never a link on screen", async () => {
    const { status, data } = await post(valid);
    expect(status).toBe(200);
    expect(data).toEqual({ success: true, message: expect.stringContaining("Check your inbox") });
    expect(start).toHaveBeenCalledWith({
      name: "Ana", email: "ana@example.com", partnerId: null, tokenHash: expect.stringMatching(/^[0-9a-f]{64}$/), expiresAt: expect.any(String),
    });
    expect(send).toHaveBeenCalledTimes(1);
    const mail = send.mock.calls[0][0];
    expect(mail).toMatchObject({ to: "ana@example.com", subject: "Please confirm your email for your Puen Publishing link" });
    expect(mail.text).toMatch(/\/share\/confirm\/CF-[A-Za-z0-9_-]{43}/);
    expect(mail.text).not.toContain("/s/");
  });

  it("resends a confirmed sharer's own link, answering exactly as for a new address", async () => {
    start.mockResolvedValue({ status: "confirmed", sharer: { ...SHARER, confirmed: true, churchName: "Grace Church" } });
    const first = await post(valid);
    const again = await post(valid);
    expect(first).toEqual(again);
    const mail = send.mock.calls[0][0];
    expect(mail.subject).toBe("Your own Puen Publishing link");
    expect(mail.text).toContain("/s/SHARE234");
    expect(mail.text).toContain("for Grace Church");
    // Each request is its own email; two resends must not collide on one key.
    expect(send.mock.calls[0][0].idempotencyKey).not.toBe(send.mock.calls[1][0].idempotencyKey);
  });

  it("saves the church whose link brought the sign up, and no church for any other code", async () => {
    await post(valid, "puen_church=ABCDEFGH");
    expect(start).toHaveBeenLastCalledWith(expect.objectContaining({ partnerId: "c1" }));
    for (const answer of [{ id: "u1", name: "Pacific Union", level: "union", status: "confirmed", contactEmail: null }, "missing", null]) {
      byCode.mockResolvedValueOnce(answer);
      await post(valid, "puen_church=ABCDEFGH");
      expect(start).toHaveBeenLastCalledWith(expect.objectContaining({ partnerId: null }));
    }
  });

  it("answers a bot exactly as a person, and saves and sends nothing", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const bot = await post({ ...valid, website: "spam" });
    expect(bot).toEqual(await post(valid));
    expect(start).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("names the wrong field before counting anything", async () => {
    const { status, data } = await post({ name: "Ana scam.example", email: "a@b.co" });
    expect(status).toBe(400);
    expect(data.field).toBe("name");
    expect(limit).not.toHaveBeenCalled();
  });

  it("checks each limit in order, the shared ones refusing when they cannot be counted", async () => {
    await post(valid);
    expect(limit.mock.calls).toEqual([
      ["share:127.0.0.1", 10, 60 * 60_000],
      ["share-to:ana@example.com", 3, DAY, { whenUnavailable: "refuse" }],
      ["share-global", 300, DAY, { whenUnavailable: "refuse" }],
    ]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const key of ["share:", "share-to:", "share-global"]) {
      start.mockClear();
      blocked = key;
      expect((await post(valid)).status).toBe(429);
      expect(start).not.toHaveBeenCalled();
    }
  });

  it("says it could not send when email is off, saving fails, or the email fails or throws, without logging the address", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    emailOn = false;
    expect((await post(valid)).status).toBe(503);
    expect(start).not.toHaveBeenCalled();
    emailOn = true;
    start.mockResolvedValueOnce(null);
    expect((await post(valid)).status).toBe(503);
    send.mockResolvedValueOnce({ sent: false, reason: "rejected" });
    expect((await post(valid)).status).toBe(503);
    send.mockRejectedValueOnce(new Error("down"));
    expect((await post(valid)).status).toBe(503);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("ana@example.com");
  });
});
