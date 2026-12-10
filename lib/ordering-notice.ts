import { PRINTED_BOOKS, type PrintedBookKey } from "@/lib/checkout";
import { publisherBrand } from "@/lib/book";
import { getSiteOrigin } from "@/lib/site";
import { sendEmail } from "@/lib/email";
import { isStripeTestMode } from "@/lib/stripe";
import { claimOrderingNotices, finishOrderingNotice, type OrderingNotice } from "@/lib/ordering-notice-store";

/**
 * "Ordering is open": the one email each parent who reserved a book receives
 * when live payments start. Plain text, because it is read on any phone, and
 * it promises nothing the shop has not got: no price, no delivery date.
 */

/** Resend's default limit is 2 requests a second; one send every 600 ms stays under it. */
export const SEND_SPACING_MS = 600;
/**
 * Stop starting new sends after this long, so a batch always ends inside the
 * route's 60 s limit: a send can take up to 8 s (lib/email.ts), and a request
 * cut off mid-send would leave its row's outcome unknown.
 */
export const BATCH_DEADLINE_MS = 40_000;

export const TEST_MODE_REFUSAL = "Ordering is not open yet: payments are still in test mode, so no parent is emailed.";

export function orderingNoticeText({ firstName, books }: Pick<OrderingNotice, "firstName" | "books">): { subject: string; text: string } {
  const keys = (Object.keys(books) as PrintedBookKey[]).filter((key) => key in PRINTED_BOOKS).sort();
  if (keys.length === 0) throw new Error("orderingNoticeText: no book to name");
  const origin = getSiteOrigin();
  const site = new URL(origin).host.replace(/^www\./, "");
  const lines = keys.map((key) => {
    const copies = books[key]!;
    return [`${copies} ${copies === 1 ? "copy" : "copies"} of ${PRINTED_BOOKS[key].title}`, `Order here: ${origin}${PRINTED_BOOKS[key].returnPath}`];
  });

  const text = [
    `Hello ${firstName.trim()},`,
    "",
    `You reserved ${keys.length === 1 ? "a book" : "books"} on ${site}, and ordering is now open.`,
    "",
    ...lines.flatMap(([what, where]) => [what, where, ""]),
    "Reserving did not charge you anything, and nothing is ordered until you check out.",
    "",
    "We are sending this one email because you reserved a copy. Questions? Just reply to this email.",
    "",
    publisherBrand.fullCredit,
    publisherBrand.imprint.cityState,
  ].join("\n");

  const subject = keys.length === 1 ? `Ordering is open: ${PRINTED_BOOKS[keys[0]].title}` : "Ordering is open for the books you reserved";
  return { subject, text };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type DeliveryResult =
  | { ok: true; accepted: number; pending: number }
  | { ok: false; reason: "test-mode" | "unavailable" };

/**
 * Send one batch. Each row keeps one provider key for every attempt, so a send
 * that reached Resend before a crash is not sent twice by the retry.
 */
export async function deliverOrderingNotices(
  wait: (ms: number) => Promise<unknown> = pause,
  now: () => number = Date.now
): Promise<DeliveryResult> {
  if (isStripeTestMode()) return { ok: false, reason: "test-mode" };
  const started = now();
  const claimed = await claimOrderingNotices();
  if (!claimed) return { ok: false, reason: "unavailable" };

  let accepted = 0;
  let pending = 0;
  for (const bad of claimed.bad) {
    await finishOrderingNotice(bad, false, "unreadable");
    pending += 1;
  }
  for (const [i, notice] of claimed.good.entries()) {
    // Out of time: hand the row back unsent rather than risk being cut off mid-send.
    if (now() - started > BATCH_DEADLINE_MS) {
      await finishOrderingNotice(notice, false, "deadline");
      pending += 1;
      continue;
    }
    if (i > 0) await wait(SEND_SPACING_MS);
    let sent = false;
    let failure = "error";
    try {
      const { subject, text } = orderingNoticeText(notice);
      const result = await sendEmail({
        to: notice.email,
        subject,
        text,
        fromName: "Puen Publishing",
        replyTo: publisherBrand.imprint.email,
        idempotencyKey: `ordering-opens/${notice.id}`,
      });
      sent = result.sent;
      if (!result.sent) failure = result.reason;
    } catch {
      console.error("[ordering-notices] a send attempt failed");
    }
    const finished = await finishOrderingNotice(notice, sent, sent ? null : failure);
    if (sent && finished) accepted += 1;
    else pending += 1;
  }
  return { ok: true, accepted, pending };
}
