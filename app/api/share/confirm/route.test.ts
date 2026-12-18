import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { hashConfirmToken } from "@/lib/partner-confirm";

/** POST /api/share/confirm with the store, email and rate limit faked at their edges. */

const SHARER = {
  id: "00000000-0000-4000-8000-000000000005", code: "SHARE234", name: "Ana", email: "ana@example.com",
  churchId: "c1", churchName: "Grace Church", confirmed: true, createdAt: "2026-12-18T10:00:00Z",
};
const confirm = vi.fn();
vi.mock("@/lib/sharer-store", () => ({ confirmSharer: (...a: unknown[]) => confirm(...a) }));
const send = vi.fn();
let emailOn = true;
vi.mock("@/lib/email", () => ({ emailConfigured: () => emailOn, sendEmail: (...a: unknown[]) => send(...a) }));
vi.mock("@/lib/notifications", () => ({ approvalRecipient: () => "ray@puen.example" }));
let allowed = true;
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => ({ ok: allowed, retryAfter: 60 }), clientIp: () => "127.0.0.1" }));

const { POST } = await import("./route");

const TOKEN = `CF-${"A".repeat(43)}`;
const post = async (body: unknown) => {
  const res = await POST(new NextRequest("https://puenpublishing.com/api/share/confirm", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, data: await res.json() };
};

beforeEach(() => {
  vi.clearAllMocks();
  allowed = true;
  emailOn = true;
  confirm.mockResolvedValue(SHARER);
  send.mockResolvedValue({ sent: true, id: "e" });
});

describe("POST /api/share/confirm", () => {
  it("confirms by the token's hash and answers the sharer's own link and handbills", async () => {
    const { status, data } = await post({ token: TOKEN });
    expect(status).toBe(200);
    expect(confirm).toHaveBeenCalledWith(hashConfirmToken(TOKEN));
    expect(data.link).toMatch(/\/s\/SHARE234$/);
    expect(data.handbills).toHaveLength(4);
    expect(data.churchLink).toMatch(/\/join\/s\/SHARE234$/);
    expect(data).not.toHaveProperty("email");
  });

  it("emails the link once and tells Ray once, replies going to the sharer", async () => {
    await post({ token: TOKEN });
    const [toSharer, toRay] = send.mock.calls.map((c) => c[0]);
    expect(toSharer).toMatchObject({ to: "ana@example.com", idempotencyKey: `share-link-${SHARER.id}` });
    expect(toRay).toMatchObject({ to: "ray@puen.example", replyTo: "ana@example.com", idempotencyKey: `share-notice-${SHARER.id}` });
    expect(toRay.text).toContain("Grace Church");
  });

  it("still shows the link when the emails fail", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    send.mockRejectedValue(new Error("down"));
    expect((await post({ token: TOKEN })).status).toBe(200);
  });

  it("answers 404 for a used, expired or impossible token, 503 when it cannot be written, 429 past the limit", async () => {
    confirm.mockResolvedValueOnce("missing");
    expect((await post({ token: TOKEN })).status).toBe(404);
    expect((await post({ token: "nope" })).status).toBe(404);
    confirm.mockResolvedValueOnce(null);
    expect((await post({ token: TOKEN })).status).toBe(503);
    allowed = false;
    expect((await post({ token: TOKEN })).status).toBe(429);
  });
});
