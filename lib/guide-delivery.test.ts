import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The store and the email are faked; what is tested is the order of steps and
 * what happens to a code that never reached the buyer. The library's own rules
 * (names, code format) are the real ones.
 */

const createGrant = vi.fn();
const findGrantBySession = vi.fn();
const deleteUnsentGrant = vi.fn();
const markGrantEmailed = vi.fn();
const sendGuideCode = vi.fn();

vi.mock("@/lib/library-store", () => ({
  createGrant: (...a: unknown[]) => createGrant(...a),
  findGrantBySession: (...a: unknown[]) => findGrantBySession(...a),
  deleteUnsentGrant: (...a: unknown[]) => deleteUnsentGrant(...a),
  markGrantEmailed: (...a: unknown[]) => markGrantEmailed(...a),
}));
vi.mock("@/lib/notifications", () => ({ sendGuideCode: (...a: unknown[]) => sendGuideCode(...a) }));

const { deliverPaidGuide, FALLBACK_NAME, UNSENT_GRANT_STALE_MS, ANOTHER_DELIVERY, STATUS_UNKNOWN } = await import("@/lib/guide-delivery");

const NOW = new Date("2026-12-10T12:00:00.000Z");
const GRANT = { id: "8f14e45f-ceea-4e6b-a1a8-7b9d2b5c1e01", emailSentAt: null, createdAt: NOW.toISOString() };
const order = (over: Record<string, unknown> = {}) => ({
  sessionId: "cs_test_guide",
  guideSlug: "neighborhood-book-2-guide",
  email: "parent@example.com",
  name: "Jane Smith",
  now: NOW,
  ...over,
});
const made = (id = GRANT.id) => ({ ok: true, grant: { ...GRANT, id }, code: "ABCD2345WXYZ" });
const duplicate = { ok: false, reason: "duplicate" };
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

beforeEach(() => {
  vi.clearAllMocks();
  createGrant.mockResolvedValue(made());
  sendGuideCode.mockResolvedValue({ sent: true, id: "msg_1" });
  markGrantEmailed.mockResolvedValue(true);
  deleteUnsentGrant.mockResolvedValue(true);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("deliverPaidGuide", () => {
  it("makes a purchase code for that Guide, emails it in its display form, and records the send", async () => {
    expect(await deliverPaidGuide(order())).toEqual({ ok: true, nameFallback: false });
    expect(createGrant).toHaveBeenCalledWith({
      kind: "purchase",
      bookSlug: "neighborhood-book-2-guide",
      recipientName: "Jane Smith",
      recipientEmail: "parent@example.com",
      stripeSessionId: "cs_test_guide",
      now: NOW,
    });
    expect(sendGuideCode).toHaveBeenCalledWith({
      to: "parent@example.com",
      guideTitle: "The Neighborhood Chronicles, Book 2: Parent's Guide",
      code: "ABCD-2345-WXYZ",
      idempotencyKey: `guide-code:${GRANT.id}`,
      namePrinted: true,
      replacesEarlier: false,
    });
    expect(markGrantEmailed).toHaveBeenCalledWith(GRANT.id, NOW);
    expect(deleteUnsentGrant).not.toHaveBeenCalled();
  });

  it.each([undefined, null, "", "😀😀", "   "])("prints %j as the family name when the buyer's name cannot be printed", async (name) => {
    expect(await deliverPaidGuide(order({ name }))).toEqual({ ok: true, nameFallback: true });
    expect(createGrant.mock.calls[0][0].recipientName).toBe(FALLBACK_NAME);
    expect(sendGuideCode.mock.calls[0][0].namePrinted).toBe(false);
  });

  it.each([undefined, null, "parents-guide", "neighborhood-book-2", "__proto__", 2])(
    "refuses an unknown Guide %j without making anything", async (guideSlug) => {
      expect(await deliverPaidGuide(order({ guideSlug }))).toEqual({ ok: false, retry: false, reason: "unknown guide" });
      expect(createGrant).not.toHaveBeenCalled();
    });

  it("refuses when Stripe gave no email: nowhere to send the code", async () => {
    expect(await deliverPaidGuide(order({ email: undefined }))).toEqual({ ok: false, retry: false, reason: "no buyer email" });
    expect(createGrant).not.toHaveBeenCalled();
  });

  it("does nothing more for a redelivered event whose code was already emailed, and raises no new name alert", async () => {
    createGrant.mockResolvedValue(duplicate);
    findGrantBySession.mockResolvedValue({ ...GRANT, emailSentAt: ago(60_000) });
    expect(await deliverPaidGuide(order({ name: null }))).toEqual({ ok: true, nameFallback: false });
    expect(sendGuideCode).not.toHaveBeenCalled();
    expect(deleteUnsentGrant).not.toHaveBeenCalled();
  });

  it("leaves an unsent code alone while another delivery may still be sending it, and asks for a retry", async () => {
    createGrant.mockResolvedValue(duplicate);
    findGrantBySession.mockResolvedValue({ ...GRANT, createdAt: ago(30_000) });
    expect(await deliverPaidGuide(order())).toEqual({ ok: false, retry: true, reason: ANOTHER_DELIVERY });
    expect(deleteUnsentGrant).not.toHaveBeenCalled();
    expect(sendGuideCode).not.toHaveBeenCalled();
  });

  it("replaces a code an earlier delivery left unsent, and says so in the new email", async () => {
    createGrant.mockResolvedValueOnce(duplicate).mockResolvedValueOnce(made("00000000-0000-4000-8000-000000000002"));
    findGrantBySession.mockResolvedValue({ ...GRANT, createdAt: ago(UNSENT_GRANT_STALE_MS + 1) });
    expect(await deliverPaidGuide(order())).toEqual({ ok: true, nameFallback: false });
    expect(deleteUnsentGrant).toHaveBeenCalledWith(GRANT.id);
    expect(sendGuideCode).toHaveBeenCalledTimes(1);
    expect(sendGuideCode.mock.calls[0][0].idempotencyKey).toBe("guide-code:00000000-0000-4000-8000-000000000002");
    expect(sendGuideCode.mock.calls[0][0].replacesEarlier).toBe(true);
  });

  it("asks for a retry when the stale code cannot be removed", async () => {
    createGrant.mockResolvedValue(duplicate);
    findGrantBySession.mockResolvedValue({ ...GRANT, createdAt: ago(UNSENT_GRANT_STALE_MS + 1) });
    deleteUnsentGrant.mockResolvedValue(false);
    expect(await deliverPaidGuide(order())).toEqual({ ok: false, retry: true, reason: "library: stale grant not removed" });
    expect(createGrant).toHaveBeenCalledTimes(1);
  });

  it("never deletes on a guess: an unsent grant it cannot date goes to Ray, not into endless retries", async () => {
    createGrant.mockResolvedValue(duplicate);
    findGrantBySession.mockResolvedValue({ ...GRANT, createdAt: "not a date" });
    expect(await deliverPaidGuide(order())).toEqual({ ok: false, retry: false, reason: STATUS_UNKNOWN });
    expect(deleteUnsentGrant).not.toHaveBeenCalled();
  });

  it("gives up after one replacement rather than looping", async () => {
    createGrant.mockResolvedValue(duplicate);
    findGrantBySession.mockResolvedValue(null);
    expect(await deliverPaidGuide(order())).toEqual({ ok: false, retry: true, reason: "library: grant could not be made" });
    expect(createGrant).toHaveBeenCalledTimes(2);
  });

  it("asks for a retry when the duplicate cannot be looked up", async () => {
    createGrant.mockResolvedValue(duplicate);
    findGrantBySession.mockResolvedValue("error");
    expect(await deliverPaidGuide(order())).toEqual({ ok: false, retry: true, reason: "library: lookup failed" });
  });

  it.each([
    ["unavailable", true],
    ["error", true],
    ["unknown-book", false],
    ["invalid-name", false],
  ])("maps a library %s to retry=%s", async (reason, retry) => {
    createGrant.mockResolvedValue({ ok: false, reason });
    expect(await deliverPaidGuide(order())).toEqual({ ok: false, retry, reason: `library: ${reason}` });
    expect(sendGuideCode).not.toHaveBeenCalled();
  });

  it.each([
    [{ sent: false, reason: "timeout" }, true],
    [{ sent: false, reason: "error" }, true],
  ])("keeps the code when the email may have gone out anyway (%j), and asks for a retry", async (result, retry) => {
    sendGuideCode.mockResolvedValue(result);
    expect(await deliverPaidGuide(order())).toEqual({ ok: false, retry, reason: `email: ${result.reason}` });
    expect(deleteUnsentGrant).not.toHaveBeenCalled();
    expect(markGrantEmailed).not.toHaveBeenCalled();
  });

  it.each([
    [{ sent: false, reason: "rejected", error: "HTTP 503: busy" }, true],
    [{ sent: false, reason: "rejected", error: "HTTP 403: domain not verified" }, false],
    [{ sent: false, reason: "not-configured" }, false],
    [{ sent: false, reason: "invalid-recipient" }, false],
  ])("removes the code when the email surely failed (%j), retrying only what a retry can fix", async (result, retry) => {
    sendGuideCode.mockResolvedValue(result);
    expect(await deliverPaidGuide(order())).toEqual({ ok: false, retry, reason: `email: ${result.reason}` });
    expect(deleteUnsentGrant).toHaveBeenCalledWith(GRANT.id);
    expect(markGrantEmailed).not.toHaveBeenCalled();
  });

  it("still reports success when the code went out but its send time was not saved, flagged for Ray", async () => {
    markGrantEmailed.mockResolvedValue(false);
    expect(await deliverPaidGuide(order())).toEqual({ ok: true, nameFallback: false, unmarked: true });
    expect(deleteUnsentGrant).not.toHaveBeenCalled();
  });
});
