import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const claimOrderingNotices = vi.fn();
const finishOrderingNotice = vi.fn();
const sendEmail = vi.fn();
let live = true;

vi.mock("@/lib/ordering-notice-store", () => ({
  claimOrderingNotices: (...a: unknown[]) => claimOrderingNotices(...a),
  finishOrderingNotice: (...a: unknown[]) => finishOrderingNotice(...a),
}));
vi.mock("@/lib/email", () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a) }));
vi.mock("@/lib/stripe", () => ({ isStripeTestMode: () => !live }));

const { orderingNoticeText, deliverOrderingNotices, SEND_SPACING_MS, BATCH_DEADLINE_MS } = await import("@/lib/ordering-notice");
const { publisherBrand } = await import("@/lib/book");

const notice = (over: Record<string, unknown> = {}) => ({
  id: "8f14e45f-ceea-4e6b-a1a8-7b9d2b5c1e01",
  lease: "1b4e28ba-2fa1-41d2-883f-0016d3cca427",
  attempts: 1,
  email: "parent@example.com",
  firstName: "Jane",
  books: { "neighborhood-book-1": 2 },
  ...over,
});
const batch = (good: unknown[], bad: unknown[] = []) => ({ good, bad });

beforeEach(() => {
  live = true;
  process.env.NEXT_PUBLIC_SITE_URL = "https://www.puenpublishing.com";
  claimOrderingNotices.mockReset();
  finishOrderingNotice.mockReset().mockResolvedValue(true);
  sendEmail.mockReset().mockResolvedValue({ sent: true, id: "msg_1" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("orderingNoticeText", () => {
  it("names the book and copies, links to its buy box, and says it is the one email", () => {
    const { subject, text } = orderingNoticeText(notice({ firstName: "  Jane " }));
    expect(subject).toBe("Ordering is open: The Neighborhood Chronicles, Book 1: David and Goliath");
    expect(text).toContain("Hello Jane,");
    expect(text).toContain("You reserved a book on puenpublishing.com, and ordering is now open.");
    expect(text).toContain("2 copies of The Neighborhood Chronicles, Book 1: David and Goliath");
    expect(text).toContain("Order here: https://www.puenpublishing.com/neighborhood#order");
    expect(text).toContain("Reserving did not charge you anything");
    expect(text).toContain("We are sending this one email because you reserved a copy. Questions? Just reply to this email.");
    expect(text).toContain(publisherBrand.fullCredit);
    expect(text).toContain(publisherBrand.imprint.cityState);
  });

  it("lists both books, each with its own link, and says copy for one", () => {
    const { subject, text } = orderingNoticeText(notice({ books: { "neighborhood-book-1": 3, "geezy-book-1": 1 } }));
    expect(subject).toBe("Ordering is open for the books you reserved");
    expect(text).toContain("1 copy of The Adventures of Geezy Goober");
    expect(text).toContain("Order here: https://www.puenpublishing.com/#buy");
    expect(text).toContain("3 copies of The Neighborhood Chronicles");
    expect(text).toContain("You reserved books on puenpublishing.com");
  });

  it("names the site it was sent from, so a preview deployment never points elsewhere", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://preview.example.com";
    const { text } = orderingNoticeText(notice());
    expect(text).toContain("on preview.example.com");
    expect(text).toContain("Order here: https://preview.example.com/neighborhood#order");
  });

  it("promises no price, delivery time or discount", () => {
    const { text } = orderingNoticeText(notice({ books: { "neighborhood-book-1": 1, "geezy-book-1": 1 } }));
    expect(text).not.toMatch(/\$|ship|deliver|days|free|discount|%/i);
  });

  it("refuses to write an email that names no book", () => {
    expect(() => orderingNoticeText(notice({ books: {} }))).toThrow(/no book/);
  });
});

describe("deliverOrderingNotices", () => {
  const noWait = vi.fn().mockResolvedValue(undefined);

  it("sends nothing while payments are in test mode", async () => {
    live = false;
    expect(await deliverOrderingNotices(noWait)).toEqual({ ok: false, reason: "test-mode" });
    expect(claimOrderingNotices).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends each claimed row with its own provider key and a reply address, spaced, and finishes it", async () => {
    const second = notice({ id: "00000000-0000-4000-8000-000000000002", email: "other@example.com" });
    claimOrderingNotices.mockResolvedValue(batch([notice(), second]));
    expect(await deliverOrderingNotices(noWait)).toEqual({ ok: true, accepted: 2, pending: 0 });
    expect(sendEmail.mock.calls.map(([m]) => m.idempotencyKey)).toEqual([
      "ordering-opens/8f14e45f-ceea-4e6b-a1a8-7b9d2b5c1e01",
      "ordering-opens/00000000-0000-4000-8000-000000000002",
    ]);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({
      to: "parent@example.com",
      fromName: "Puen Publishing",
      replyTo: publisherBrand.imprint.email,
    });
    expect(noWait).toHaveBeenCalledWith(SEND_SPACING_MS);
    expect(finishOrderingNotice).toHaveBeenCalledWith(notice(), true, null);
  });

  it("finishes unreadable rows as failed without sending, and still sends the good ones", async () => {
    const bad = { id: "00000000-0000-4000-8000-000000000003", lease: "1b4e28ba-2fa1-41d2-883f-0016d3cca427" };
    claimOrderingNotices.mockResolvedValue(batch([notice()], [bad]));
    expect(await deliverOrderingNotices(noWait)).toEqual({ ok: true, accepted: 1, pending: 1 });
    expect(finishOrderingNotice).toHaveBeenCalledWith(bad, false, "unreadable");
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("stops starting sends past the deadline and hands the rest back unsent", async () => {
    let clock = 0;
    const now = () => clock;
    claimOrderingNotices.mockResolvedValue(batch([notice(), notice({ id: "00000000-0000-4000-8000-000000000002" })]));
    sendEmail.mockImplementation(async () => {
      clock += BATCH_DEADLINE_MS + 1;
      return { sent: true, id: "m" };
    });
    expect(await deliverOrderingNotices(noWait, now)).toEqual({ ok: true, accepted: 1, pending: 1 });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(finishOrderingNotice.mock.calls[1].slice(1)).toEqual([false, "deadline"]);
  });

  it("leaves a failed send unsent with its reason, and keeps going", async () => {
    claimOrderingNotices.mockResolvedValue(batch([notice(), notice({ id: "00000000-0000-4000-8000-000000000002" })]));
    sendEmail.mockResolvedValueOnce({ sent: false, reason: "timeout" });
    expect(await deliverOrderingNotices(noWait)).toEqual({ ok: true, accepted: 1, pending: 1 });
    expect(finishOrderingNotice.mock.calls[0].slice(1)).toEqual([false, "timeout"]);
  });

  it("counts a send whose finish was not recorded as pending, not done", async () => {
    claimOrderingNotices.mockResolvedValue(batch([notice()]));
    finishOrderingNotice.mockResolvedValue(false);
    expect(await deliverOrderingNotices(noWait)).toEqual({ ok: true, accepted: 0, pending: 1 });
  });

  it("finishes a row as failed when writing or sending throws", async () => {
    claimOrderingNotices.mockResolvedValue(batch([notice({ books: {} })]));
    expect(await deliverOrderingNotices(noWait)).toEqual({ ok: true, accepted: 0, pending: 1 });
    expect(finishOrderingNotice.mock.calls[0].slice(1)).toEqual([false, "error"]);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("says unavailable when the outbox cannot be read", async () => {
    claimOrderingNotices.mockResolvedValue(null);
    expect(await deliverOrderingNotices(noWait)).toEqual({ ok: false, reason: "unavailable" });
  });

  it("does nothing on an empty batch", async () => {
    claimOrderingNotices.mockResolvedValue(batch([]));
    expect(await deliverOrderingNotices(noWait)).toEqual({ ok: true, accepted: 0, pending: 0 });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
