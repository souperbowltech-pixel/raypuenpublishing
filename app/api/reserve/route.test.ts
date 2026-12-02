import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const saveMock = vi.fn();
const notifyMock = vi.fn();

vi.mock("@/lib/reservation-store", () => ({
  saveReservation: (...args: unknown[]) => saveMock(...args),
  notifyReservation: (...args: unknown[]) => notifyMock(...args),
}));

let rateLimitOk: Record<string, boolean> = {};
const rateLimitMock = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: async (key: string, ...rest: unknown[]) => {
    rateLimitMock(key, ...rest);
    return { ok: rateLimitOk[key] ?? true, retryAfter: 60 };
  },
  clientIp: () => "127.0.0.1",
}));

const { POST } = await import("./route");

const URL = "https://books.example/api/reserve";

function request(body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const valid = { name: "Maria Santos", email: "maria@family.example", book: "neighborhood-book-1", copies: 2 };

describe("POST /api/reserve", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rateLimitOk = {};
    saveMock.mockResolvedValue({ ok: true, created: true });
    notifyMock.mockResolvedValue({ sent: true, id: "e1" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("saves a valid reservation, tells Ray, and is never cached", async () => {
    const res = await POST(request(valid));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ success: true });
    expect(saveMock).toHaveBeenCalledWith({ name: "Maria Santos", email: "maria@family.example", book: "neighborhood-book-1", copies: 2 });
    expect(notifyMock).toHaveBeenCalledTimes(1);
    expect(rateLimitMock).toHaveBeenCalledWith("reserve:127.0.0.1", 30, 3_600_000);
  });

  it("does not email Ray again when the same parent reserves the same book again", async () => {
    saveMock.mockResolvedValue({ ok: true, created: false });
    const res = await POST(request(valid));
    expect(res.status).toBe(200);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it("still saves but stops emailing Ray once the hourly email cap is reached", async () => {
    rateLimitOk["reserve:owner-email"] = false;
    const res = await POST(request(valid));
    expect(res.status).toBe(200);
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it("still succeeds when the email to Ray fails or throws, because the row is saved", async () => {
    notifyMock.mockResolvedValue({ sent: false, reason: "timeout" });
    expect((await POST(request(valid))).status).toBe(200);
    notifyMock.mockRejectedValue(new Error("network"));
    expect((await POST(request(valid))).status).toBe(200);
  });

  it("returns 503 and sends no email when the database fails", async () => {
    saveMock.mockResolvedValue({ ok: false, reason: "error" });
    const res = await POST(request(valid));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain("could not save");
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it("refuses reservations once payments are live, saving nothing", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_example");
    const res = await POST(request(valid));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("Ordering is open");
    expect(saveMock).not.toHaveBeenCalled();
  });

  it("names the field that is wrong, and saves nothing", async () => {
    const res = await POST(request({ ...valid, copies: 50 }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ field: "copies" });
    expect(saveMock).not.toHaveBeenCalled();
    expect(rateLimitMock).not.toHaveBeenCalled();
  });

  it("refuses a cross-site post, a non-JSON body and an oversized body", async () => {
    expect((await POST(request(valid, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await POST(request(valid, { "Content-Type": "text/plain" }))).status).toBe(415);
    expect((await POST(request({ ...valid, name: "a".repeat(100_000) }))).status).toBe(413);
    expect(saveMock).not.toHaveBeenCalled();
  });

  it.each([["null"], ["[1,2]"], ['"text"'], ["{not json"]])("refuses a body that is not a JSON object: %s", async (body) => {
    expect((await POST(request(body))).status).toBe(400);
  });

  it("answers a bot like a person and saves nothing", async () => {
    const res = await POST(request({ ...valid, website: "spam" }));
    expect(res.status).toBe(200);
    expect(saveMock).not.toHaveBeenCalled();
  });

  it("returns 429 with Retry-After when one connection sends too many", async () => {
    rateLimitOk["reserve:127.0.0.1"] = false;
    const res = await POST(request(valid));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(saveMock).not.toHaveBeenCalled();
  });
});
