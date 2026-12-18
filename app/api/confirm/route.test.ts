import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";
import { hashConfirmToken } from "@/lib/partner-confirm";

/** POST /api/confirm with the store and rate limit faked at their edges. */

const confirm = vi.fn();
vi.mock("@/lib/partner-store", () => ({ confirmPartner: (...a: unknown[]) => confirm(...a) }));

let allowed = true;
const limit = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: (...a: unknown[]) => {
    limit(...a);
    return { ok: allowed, retryAfter: 60 };
  },
  clientIp: () => "127.0.0.1",
}));

const { POST } = await import("./route");

const TOKEN = `CF-${"A".repeat(43)}`;

function request(body: unknown, throws = false): NextRequest {
  return {
    headers: { get: () => "application/json" },
    json: async () => {
      if (throws) throw new Error("bad json");
      return body;
    },
  } as unknown as NextRequest;
}
const post = async (body: unknown) => {
  const res = await POST(request(body));
  return { status: res.status, headers: res.headers, data: await res.json() };
};

beforeEach(() => {
  vi.clearAllMocks();
  allowed = true;
  confirm.mockResolvedValue("confirmed");
});

describe("POST /api/confirm", () => {
  it("confirms the pending body by the token's hash", async () => {
    const { status, data } = await post({ token: TOKEN });
    expect(status).toBe(200);
    expect(data).toEqual({ success: true });
    expect(confirm).toHaveBeenCalledWith({ tokenHash: hashConfirmToken(TOKEN) });
    expect(limit).toHaveBeenCalledWith("confirm:127.0.0.1", 20, 60_000);
  });

  it("answers 404 for a used, expired or unknown token, saying nothing more is needed", async () => {
    confirm.mockResolvedValue("missing");
    const { status, data } = await post({ token: TOKEN });
    expect(status).toBe(404);
    expect(data.error).toContain("Nothing more is needed");
  });

  it("refuses a token that cannot be one without counting it or asking the database", async () => {
    for (const body of [{ token: "nope" }, {}, null, "x"]) expect((await post(body)).status).toBe(404);
    expect((await POST(request(null, true))).status).toBe(400);
    expect(limit).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("answers 429 with Retry-After once a connection tries too many", async () => {
    allowed = false;
    const { status, headers } = await post({ token: TOKEN });
    expect(status).toBe(429);
    expect(headers.get("Retry-After")).toBe("60");
    expect(confirm).not.toHaveBeenCalled();
  });

  it("answers 503 when the database cannot be reached", async () => {
    confirm.mockResolvedValue("unavailable");
    expect((await post({ token: TOKEN })).status).toBe(503);
  });
});
