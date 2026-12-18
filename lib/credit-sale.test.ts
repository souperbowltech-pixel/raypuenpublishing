import { describe, it, expect, vi, beforeEach } from "vitest";

/** creditSale with the stores faked at their edges; the rules themselves are in lib/sale-credits.test.ts. */

const byCode = vi.fn();
const line = vi.fn();
vi.mock("@/lib/partner-store", () => ({ partnerByCode: (...a: unknown[]) => byCode(...a), partnerLine: (...a: unknown[]) => line(...a) }));
const sharerCode = vi.fn();
vi.mock("@/lib/sharer-store", () => ({ sharerByCode: (...a: unknown[]) => sharerCode(...a) }));
const rates = vi.fn();
const before = vi.fn();
const insert = vi.fn();
vi.mock("@/lib/credit-store", () => ({
  getRates: () => rates(),
  sharerSalesBefore: (...a: unknown[]) => before(...a),
  insertCredits: (...a: unknown[]) => insert(...a),
}));

const { creditSale } = await import("@/lib/credit-sale");

const church = { id: "church", name: "Grace Church", level: "church", status: "confirmed", countries: [] };
const session = (meta: Record<string, string>, country = "US", email = "buyer@example.com") => ({
  id: "cs_test_1", customer_details: { email }, metadata: { channel: "retail", quantity: "2", ...meta },
  collected_information: { shipping_details: { address: { country } } },
});

beforeEach(() => {
  vi.clearAllMocks();
  byCode.mockResolvedValue({ id: "church", name: "Grace Church", level: "church", status: "confirmed", contactEmail: null });
  line.mockResolvedValue([church]);
  sharerCode.mockResolvedValue({ id: "s1", code: "SHARE234", name: "Ana", email: "a@b.co", churchId: "hope", churchName: "Hope", confirmed: true, createdAt: "x" });
  rates.mockResolvedValue({ church: 250, conference: 50, union: 10, top: 10, sharer: null });
  before.mockResolvedValue(0);
  insert.mockResolvedValue(true);
});

describe("creditSale", () => {
  it("credits the family's church line from the order's metadata, per copy, with the shipping country", async () => {
    expect(await creditSale(session({ church_code: "abcdefgh" }))).toBe("credited");
    expect(byCode).toHaveBeenCalledWith("ABCDEFGH");
    expect(line).toHaveBeenCalledWith("church");
    const [sessionId, country, credits] = insert.mock.calls[0];
    expect(sessionId).toBe("cs_test_1");
    expect(country).toBe("US");
    expect(credits).toEqual([expect.objectContaining({ role: "church", copies: 2, amountCents: 500 })]);
  });

  it("numbers the sharer's sale after the ones already credited, not counting this order", async () => {
    before.mockResolvedValue(2);
    await creditSale(session({ sharer_code: "SHARE234" }));
    expect(before).toHaveBeenCalledWith("s1", "cs_test_1");
    expect(insert.mock.calls[0][2]).toContainEqual(expect.objectContaining({ role: "sharer", sharerId: "s1", saleNumber: 3 }));
    // No church link of its own: the sharer's church is the family's.
    expect(line).toHaveBeenCalledWith("hope");
  });

  it("keeps the family's own church over the sharer's", async () => {
    await creditSale(session({ church_code: "ABCDEFGH", sharer_code: "SHARE234" }));
    expect(line).toHaveBeenCalledWith("church");
    expect(line).not.toHaveBeenCalledWith("hope");
  });

  it("gives a family whose church link names no church its sharer's church instead", async () => {
    for (const answer of ["missing", { id: "conf", name: "Conf", level: "conference", status: "confirmed", contactEmail: null }]) {
      line.mockClear(); byCode.mockResolvedValueOnce(answer);
      await creditSale(session({ church_code: "ABCDEFGH", sharer_code: "SHARE234" }));
      expect(line).toHaveBeenCalledWith("hope");
    }
  });

  it("never pays a sharer for their own purchase", async () => {
    await creditSale(session({ sharer_code: "SHARE234" }, "US", " A@B.co "));
    expect(insert).not.toHaveBeenCalled();
    expect(before).not.toHaveBeenCalled();
  });

  it("still credits the church line when the sharer is gone", async () => {
    sharerCode.mockResolvedValueOnce("missing");
    expect(await creditSale(session({ church_code: "ABCDEFGH", sharer_code: "SHARE234" }))).toBe("credited");
    expect(insert.mock.calls[0][2].map((c: { role: string }) => c.role)).toEqual(["church"]);
  });

  it("reads the country from either Stripe field, upper-cases it, and drops one that cannot be a country", async () => {
    await creditSale({ id: "cs_2", metadata: { quantity: "1", church_code: "ABCDEFGH" }, shipping_details: { address: { country: "ca" } } });
    expect(insert.mock.calls[0][1]).toBe("CA");
    await creditSale(session({ church_code: "ABCDEFGH" }, "USA"));
    expect(insert.mock.calls[1][1]).toBeNull();
  });

  it("credits nobody for an order with no codes, or codes that name nobody", async () => {
    expect(await creditSale(session({}))).toBe("nobody");
    expect(await creditSale(session({ church_code: "<x>" }))).toBe("nobody");
    byCode.mockResolvedValueOnce("missing");
    expect(await creditSale(session({ church_code: "ABCDEFGH" }))).toBe("nobody");
    expect(insert).not.toHaveBeenCalled();
  });

  it("reports a failure, never a wrong credit, when a lookup or the save fails", async () => {
    for (const fail of [
      () => byCode.mockResolvedValueOnce(null),
      () => rates.mockResolvedValueOnce(null),
      () => line.mockResolvedValueOnce(null),
      () => insert.mockResolvedValueOnce(false),
    ]) {
      fail();
      expect(await creditSale(session({ church_code: "ABCDEFGH" }))).toBe("failed");
    }
    sharerCode.mockResolvedValueOnce(null);
    expect(await creditSale(session({ sharer_code: "SHARE234" }))).toBe("failed");
  });

  it("never throws, and refuses a quantity that cannot be one", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    byCode.mockRejectedValueOnce(new Error("down"));
    expect(await creditSale(session({ church_code: "ABCDEFGH" }))).toBe("failed");
    expect(await creditSale(session({ church_code: "ABCDEFGH", quantity: "0" }))).toBe("invalid");
  });
});
