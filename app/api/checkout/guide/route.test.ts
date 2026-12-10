import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

const createSessionMock = vi.fn();

vi.mock("@/lib/stripe", () => ({
  // The routes now refuse to run on the build-time placeholder key.
  isStripeConfigured: () => true,
  STRIPE_NOT_CONFIGURED_MESSAGE: "Payments are not configured. Please try again shortly.",
  stripe: {
    checkout: {
      sessions: {
        create: (...args: unknown[]) => createSessionMock(...args),
      },
    },
  },
}));

let rateLimitOk = true;
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: () => ({ ok: rateLimitOk, retryAfter: 60 }),
  clientIp: () => "127.0.0.1",
}));

// Every Guide is unavailable until its master is uploaded; the tests switch
// availability per slug to reach the paying path.
const availableSlugs = new Set<string>();
vi.mock("@/lib/guides", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/guides")>();
  const withFlag = (guide: (typeof actual.PARENT_GUIDES)[number]) => ({ ...guide, available: availableSlugs.has(guide.slug) });
  return {
    ...actual,
    findGuide: (slug: unknown) => {
      const guide = actual.findGuide(slug);
      return guide ? withFlag(guide) : null;
    },
  };
});

const { POST } = await import("./route");

function buildRequest(body: unknown, malformed = false): NextRequest {
  return {
    headers: { get: () => null },
    json: async () => {
      if (malformed) throw new SyntaxError("Unexpected token");
      return body;
    },
  } as unknown as NextRequest;
}

describe("POST /api/checkout/guide (one Parent's Guide per book)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    availableSlugs.clear();
    rateLimitOk = true;
    createSessionMock.mockResolvedValue({ url: "https://checkout.stripe.com/guide-test-session" });
  });

  it.each([
    ["no body", undefined, false],
    ["malformed JSON", undefined, true],
    ["a JSON null", null, false],
    ["an array", ["neighborhood-book-2-guide"], false],
    ["no guide named", {}, false],
    ["an unknown guide", { guide: "neighborhood-book-9-guide" }, false],
    ["a printed book's slug", { guide: "neighborhood-book-1" }, false],
    ["the old single-Guide slug", { guide: "parents-guide" }, false],
    ["a prototype key", { guide: "__proto__" }, false],
    ["a number", { guide: 2 }, false],
  ])("refuses %s with 400", async (_label, body, malformed) => {
    const res = await POST(buildRequest(body, malformed));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Please choose a Parent's Guide.");
    expect(createSessionMock).not.toHaveBeenCalled();
  });

  it.each(["neighborhood-book-1-guide", "geezy-book-1-guide"])(
    "never sells a Book 1 Guide (%s): it is free after two families", async (slug) => {
      availableSlugs.add(slug);
      const res = await POST(buildRequest({ guide: slug }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("This Parent's Guide is not sold on its own.");
      expect(createSessionMock).not.toHaveBeenCalled();
    });

  it("returns 503 while the Book 2 Guide's file is not in the library", async () => {
    const res = await POST(buildRequest({ guide: "neighborhood-book-2-guide" }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("This Parent's Guide is not on sale yet.");
    expect(createSessionMock).not.toHaveBeenCalled();
  });

  describe("once the Book 2 Guide is available", () => {
    beforeEach(() => {
      availableSlugs.add("neighborhood-book-2-guide");
    });

    it("returns 429 when rate limited", async () => {
      rateLimitOk = false;
      const res = await POST(buildRequest({ guide: "neighborhood-book-2-guide" }));
      expect(res.status).toBe(429);
      expect((await res.json()).error).toBe("Too many requests");
      expect(createSessionMock).not.toHaveBeenCalled();
    });

    it("charges $19.95 for that book's Guide and names it in the metadata", async () => {
      const res = await POST(buildRequest({ guide: "neighborhood-book-2-guide" }));
      expect(res.status).toBe(200);
      expect((await res.json()).url).toBe("https://checkout.stripe.com/guide-test-session");

      expect(createSessionMock).toHaveBeenCalledTimes(1);
      const args = createSessionMock.mock.calls[0][0];
      expect(args.line_items).toHaveLength(1);
      expect(args.line_items[0].quantity).toBe(1);
      expect(args.line_items[0].price_data.unit_amount).toBe(1995);
      expect(args.line_items[0].price_data.product_data.name).toBe("The Neighborhood Chronicles, Book 2: Parent's Guide");
      expect(JSON.stringify(args.line_items)).not.toMatch(/Geezy|29\.97/);
      expect(args.metadata).toEqual({
        channel: "guide_digital",
        order_type: "guide_digital",
        guide: "neighborhood-book-2-guide",
      });
      expect(args.success_url).toContain("/checkout/success?session_id={CHECKOUT_SESSION_ID}");
      expect(args.cancel_url).toContain("/guide");
    });

    it("ignores a price or amount sent by the browser", async () => {
      await POST(buildRequest({ guide: "neighborhood-book-2-guide", price: 0.01, unit_amount: 1 }));
      expect(createSessionMock.mock.calls[0][0].line_items[0].price_data.unit_amount).toBe(1995);
    });

    it("returns 500 when Stripe session creation fails", async () => {
      createSessionMock.mockRejectedValueOnce(new Error("Stripe API down"));
      const res = await POST(buildRequest({ guide: "neighborhood-book-2-guide" }));
      expect(res.status).toBe(500);
      expect((await res.json()).error).toBe("Failed to create checkout session");
    });
  });
});
