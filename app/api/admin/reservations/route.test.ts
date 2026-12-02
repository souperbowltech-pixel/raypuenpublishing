import { NextRequest } from "next/server";
import { beforeEach, describe, it, expect, vi } from "vitest";

let signedIn = false;
let allowed = true;
const readAll = vi.fn();
vi.mock("@/lib/admin-auth", () => ({ ADMIN_COOKIE: "admin", adminConfigured: () => true, isAdminCookie: () => signedIn }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => ({ ok: allowed, retryAfter: 30 }), clientIp: () => "test-ip" }));
vi.mock("@/lib/supabase", () => ({ supabase: null }));

const store = await import("@/lib/reservation-store");
vi.spyOn(store, "listAllReservations").mockImplementation(() => readAll());
const { GET } = await import("./route");

const url = "https://books.example/api/admin/reservations";

beforeEach(() => {
  signedIn = false;
  allowed = true;
  readAll.mockReset().mockResolvedValue([
    { id: "x", name: "Maria Santos", email: "maria@family.example", book: "neighborhood-book-1", copies: 2, createdAt: "t1", updatedAt: "t2" },
  ]);
});

describe("GET /api/admin/reservations", () => {
  it("denies anyone not signed in, before reading a single row", async () => {
    expect((await GET(new NextRequest(url))).status).toBe(401);
    expect(readAll).not.toHaveBeenCalled();
  });

  it("enforces the admin rate limit before reading", async () => {
    signedIn = true;
    allowed = false;
    expect((await GET(new NextRequest(url))).status).toBe(429);
    expect(readAll).not.toHaveBeenCalled();
  });

  it("downloads every reservation as a private CSV", async () => {
    signedIn = true;
    const res = await GET(new NextRequest(url));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toContain("book-reservations.csv");
    const text = await res.text();
    expect(text).toContain('"Name","Email","Book","Copies"');
    expect(text).toContain("The Neighborhood Chronicles, Book 1");
  });

  it("says the list is unavailable rather than offering an empty CSV", async () => {
    signedIn = true;
    readAll.mockResolvedValue(null);
    expect((await GET(new NextRequest(url))).status).toBe(503);
  });
});
