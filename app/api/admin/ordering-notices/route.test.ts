import { NextRequest } from "next/server";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";

let signedIn = true;
let allowed = true;
let live = true;
const prepare = vi.fn();
const summary = vi.fn();
const deliver = vi.fn();
const problems = vi.fn();
vi.mock("@/lib/admin-auth", () => ({ ADMIN_COOKIE: "admin", adminConfigured: () => true, isAdminCookie: () => signedIn }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => ({ ok: allowed, retryAfter: 30 }), clientIp: () => "test-ip" }));
vi.mock("@/lib/stripe", () => ({ isStripeTestMode: () => !live }));
vi.mock("@/lib/ordering-notice-store", () => ({
  prepareOrderingNotices: (...a: unknown[]) => prepare(...a),
  orderingNoticeSummary: (...a: unknown[]) => summary(...a),
  orderingNoticeProblems: (...a: unknown[]) => problems(...a),
}));
vi.mock("@/lib/ordering-notice", () => ({
  TEST_MODE_REFUSAL: "Ordering is not open yet.",
  deliverOrderingNotices: (...a: unknown[]) => deliver(...a),
}));
const { POST } = await import("./route");

const request = (body: unknown = { action: "send" }, headers: Record<string, string> = {}) =>
  new NextRequest("https://books.example/api/admin/ordering-notices", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  signedIn = true;
  allowed = true;
  live = true;
  prepare.mockReset().mockResolvedValue(7);
  summary.mockReset().mockResolvedValue({ waiting: 7, sent: 0, failed: 0, unknown: 0 });
  problems.mockReset().mockResolvedValue([]);
  deliver.mockReset().mockResolvedValue({ ok: true, accepted: 2, pending: 0 });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/admin/ordering-notices", () => {
  it("refuses anyone not signed in, before touching the outbox", async () => {
    signedIn = false;
    expect((await POST(request())).status).toBe(401);
    expect(prepare).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
  });

  it("enforces the admin rate limit", async () => {
    allowed = false;
    expect((await POST(request())).status).toBe(429);
    expect(deliver).not.toHaveBeenCalled();
  });

  it("requires same-origin JSON and a known action", async () => {
    expect((await POST(request({ action: "send-all" }))).status).toBe(400);
    expect((await POST(request({}))).status).toBe(400);
    expect((await POST(request(undefined, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await POST(request(undefined, { "content-type": "text/plain" }))).status).toBe(415);
    expect(deliver).not.toHaveBeenCalled();
  });

  it.each(["prepare", "send"])("refuses %s while payments are in test mode", async (action) => {
    live = false;
    const res = await POST(request({ action }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Ordering is not open yet.");
    expect(prepare).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
  });

  it("prepares the list and reports how many are waiting", async () => {
    const res = await POST(request({ action: "prepare" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ waiting: 7, summary: { waiting: 7, sent: 0, failed: 0, unknown: 0 }, problems: [] });
    expect(deliver).not.toHaveBeenCalled();
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("sends one batch and reports what the provider accepted", async () => {
    summary.mockResolvedValue({ waiting: 5, sent: 2, failed: 0, unknown: 0 });
    problems.mockResolvedValue([{ email: "a@example.com", reason: "rejected", attempts: 5 }]);
    const res = await POST(request({ action: "send" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      accepted: 2,
      pending: 0,
      summary: { waiting: 5, sent: 2, failed: 0, unknown: 0 },
      problems: [{ email: "a@example.com", reason: "rejected", attempts: 5 }],
    });
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it("says plainly when the outbox cannot be read", async () => {
    prepare.mockResolvedValue(null);
    expect((await POST(request({ action: "prepare" }))).status).toBe(503);
    deliver.mockResolvedValue({ ok: false, reason: "unavailable" });
    expect((await POST(request({ action: "send" }))).status).toBe(503);
    deliver.mockResolvedValue({ ok: false, reason: "test-mode" });
    expect((await POST(request({ action: "send" }))).status).toBe(409);
  });
});
