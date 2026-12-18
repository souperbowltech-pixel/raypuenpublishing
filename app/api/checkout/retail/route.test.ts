import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";

/**
 * SEC-04 regression tests, retail checkout quantity bounds and validation.
 *
 * Validates that retail quantity:
 * - Defaults to 1 when omitted.
 * - Accepts whole numbers between 1 and 50.
 * - Rejects non-numbers, non-integers, numbers < 1, and numbers > 50 with 400.
 */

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

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: () => ({ ok: true, retryAfter: 0 }),
  clientIp: () => "127.0.0.1",
}));

const { POST } = await import("./route");

function buildRequest(body?: unknown, cookies: Record<string, string> = {}): NextRequest {
  return {
    cookies: { get: (name: string) => (name in cookies ? { name, value: cookies[name] } : undefined) },
    headers: {
      get: (name: string) => {
        if (name.toLowerCase() === "content-type") return "application/json";
        return null;
      },
    },
    json: async () => body ?? {},
  } as unknown as NextRequest;
}

describe("POST /api/checkout/retail (SEC-04 quantity bounds)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createSessionMock.mockResolvedValue({
      url: "https://checkout.stripe.com/test-retail-session",
    });
  });

  it("defaults quantity to 1 when body has no quantity", async () => {
    const req = buildRequest({});
    const res = await POST(req);

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.url).toBe("https://checkout.stripe.com/test-retail-session");

    expect(createSessionMock).toHaveBeenCalledTimes(1);
    const args = createSessionMock.mock.calls[0][0];
    expect(args.line_items[0].quantity).toBe(1);
    // What Stripe actually charges, not just the constant: $14.99 per book.
    expect(args.line_items[0].price_data.unit_amount).toBe(1499);
  });

  it("accepts valid whole number quantities between 1 and 50", async () => {
    for (const qty of [1, 5, 25, 50]) {
      createSessionMock.mockClear();
      const req = buildRequest({ quantity: qty });
      const res = await POST(req);

      expect(res.status).toBe(200);
      expect(createSessionMock).toHaveBeenCalledTimes(1);
      const args = createSessionMock.mock.calls[0][0];
      expect(args.line_items[0].quantity).toBe(qty);
    }
  });

  it("rejects invalid quantities with 400", async () => {
    const invalidInputs = [
      0,
      -1,
      -10,
      51,
      100,
      1.5,
      3.14,
      "5",
      "one",
      null,
      {},
      [],
      NaN,
      Infinity,
    ];

    for (const invalid of invalidInputs) {
      createSessionMock.mockClear();
      const req = buildRequest({ quantity: invalid });
      const res = await POST(req);

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBe("Quantity must be a whole number between 1 and 50.");
      expect(createSessionMock).not.toHaveBeenCalled();
    }
  });
});

describe("POST /api/checkout/retail, which book", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createSessionMock.mockResolvedValue({ url: "https://checkout.stripe.com/test-retail-session" });
  });

  const sessionArgs = () => createSessionMock.mock.calls[0][0];

  it("sells Geezy Goober when no book is named, as before", async () => {
    expect((await POST(buildRequest({}))).status).toBe(200);
    const args = sessionArgs();
    expect(args.line_items[0].price_data.product_data.name).toBe(
      "The Adventures of Geezy Goober, Volume 1: The Search for the Magic Pen"
    );
    expect(args.line_items[0].price_data.product_data.metadata.sku).toBe("PUEN-CB-001");
    expect(args.metadata).toMatchObject({ channel: "retail", sku: "PUEN-CB-001", quantity: "1" });
  });

  it("carries the church and sharer codes the family arrived with, so the sale can be credited", async () => {
    await POST(buildRequest({ book: "neighborhood-book-1" }, { puen_church: "abcd efgh", puen_sharer: "SHARE234" }));
    expect(sessionArgs().metadata).toMatchObject({ church_code: "ABCDEFGH", sharer_code: "SHARE234" });
  });

  it("carries no code for a cookie that cannot be one, nor without cookies", async () => {
    await POST(buildRequest({ book: "neighborhood-book-1" }, { puen_church: "<script>" }));
    expect(sessionArgs().metadata).not.toHaveProperty("church_code");
    expect(sessionArgs().metadata).not.toHaveProperty("sharer_code");
  });

  it("sells The Neighborhood Chronicles under its own name and SKU, at the same price, with shipping collected", async () => {
    expect((await POST(buildRequest({ book: "neighborhood-book-1", quantity: 3 }))).status).toBe(200);
    const args = sessionArgs();
    expect(args.line_items[0].price_data.product_data.name).toBe("The Neighborhood Chronicles, Book 1: David and Goliath");
    expect(args.line_items[0].price_data.unit_amount).toBe(1499);
    expect(args.line_items[0].quantity).toBe(3);
    expect(args.metadata).toMatchObject({ channel: "retail", sku: "PUEN-NC-001", quantity: "3" });
    expect(args.shipping_address_collection.allowed_countries).toContain("US");
  });

  it("sends a buyer who backs out to the box of the book they were buying", async () => {
    await POST(buildRequest({ book: "neighborhood-book-1" }));
    expect(sessionArgs().cancel_url).toMatch(/\/checkout\/cancel\?book=neighborhood-book-1$/);
  });

  it("names the NC book on the line item itself, which is what Stripe shows the buyer", async () => {
    await POST(buildRequest({ book: "neighborhood-book-1" }));
    const product = sessionArgs().line_items[0].price_data.product_data;
    expect(product.metadata.sku).toBe("PUEN-NC-001");
    expect(product.description).toBe("A 48-page coloring book with 25 character developing entries, for children ages 3 to 7.");
  });

  it("accepts Geezy named outright, and still checks the quantity for NC", async () => {
    expect((await POST(buildRequest({ book: "geezy-book-1" }))).status).toBe(200);
    expect((await POST(buildRequest({ book: "neighborhood-book-1", quantity: 51 }))).status).toBe(400);
  });

  it("treats a JSON null, string or array body as an empty order, never a crash", async () => {
    for (const body of [null, "hello", [1, 2]]) {
      createSessionMock.mockClear();
      const req = { headers: { get: () => "application/json" }, json: async () => body } as unknown as NextRequest;
      expect((await POST(req)).status).toBe(200);
      expect(sessionArgs().metadata).toMatchObject({ sku: "PUEN-CB-001", quantity: "1" });
    }
  });

  it("refuses a book that is not on sale, without asking Stripe", async () => {
    for (const book of ["parents-guide", "toString", "__proto__", 7, null, ""]) {
      const res = await POST(buildRequest({ book }));
      expect(res.status).toBe(400);
    }
    expect(createSessionMock).not.toHaveBeenCalled();
  });
});
