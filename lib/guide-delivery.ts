import { findGuide } from "@/lib/guides";
import { cleanRecipientName, formatCode } from "@/lib/library";
import { createGrant, deleteUnsentGrant, findGrantBySession, markGrantEmailed } from "@/lib/library-store";
import { sendGuideCode } from "@/lib/notifications";
import { emailFailureIsTransient } from "@/lib/email";

/**
 * Hand a paid Parent's Guide to its buyer: a purchase code for the private
 * library, sent by email. Called by the Stripe webhook, which may deliver the
 * same event more than once, and at the same time.
 *
 * The code is stored only as a hash, so once made it can be sent only now. One
 * checkout has at most one grant (`stripe_session_id` is unique), so a
 * redelivered event finds the Guide already sent and does nothing. A grant
 * whose email surely failed is removed so a retry starts clean; one whose email
 * may have gone out is kept, so the code in the buyer's inbox still opens,
 * until a later delivery replaces it and says so in its email.
 */

/** Printed on the copy when the buyer's name cannot be: Stripe's name field is free text. */
export const FALLBACK_NAME = "Puen Publishing Family";

/**
 * A grant with no email time younger than this may belong to a delivery still
 * sending, so it is left alone and Stripe retries later. Older, that delivery
 * died or gave up, and the grant is replaced.
 */
export const UNSENT_GRANT_STALE_MS = 5 * 60 * 1000;

/** Another delivery of the same event holds the grant: not a failure, just wait. */
export const ANOTHER_DELIVERY = "another delivery is sending";

/** A row the rules cannot date is never deleted on a guess: Ray issues a code by hand. */
export const STATUS_UNKNOWN = "library: unsent grant has no readable creation time";

/** Failures where Resend may still have accepted the email: the request gave up on our side. */
const AMBIGUOUS_EMAIL_FAILURES = new Set(["timeout", "error"]);

export type GuideDelivery =
  /** `unmarked`: the code went out but its send time was not saved, so Ray is told. */
  | { ok: true; nameFallback: boolean; unmarked?: boolean }
  | { ok: false; retry: boolean; reason: string };

export interface PaidGuide {
  sessionId: string;
  guideSlug: unknown;
  email: string | null | undefined;
  name: string | null | undefined;
  now?: Date;
}

export async function deliverPaidGuide(order: PaidGuide): Promise<GuideDelivery> {
  const guide = findGuide(order.guideSlug);
  if (!guide) return { ok: false, retry: false, reason: "unknown guide" };
  if (!order.email) return { ok: false, retry: false, reason: "no buyer email" };

  const cleaned = cleanRecipientName(order.name);
  const name = cleaned ?? FALLBACK_NAME;
  const nameFallback = cleaned === null;
  const now = order.now ?? new Date();
  // True once this delivery replaced a code an earlier one may have sent.
  let replacing = false;

  // Two tries: the second only after replacing a grant an earlier delivery left unsent.
  for (let attempt = 0; attempt < 2; attempt++) {
    const created = await createGrant({
      kind: "purchase",
      bookSlug: guide.slug,
      recipientName: name,
      recipientEmail: order.email,
      stripeSessionId: order.sessionId,
      now,
    });

    if (!created.ok) {
      if (created.reason !== "duplicate") {
        return { ok: false, retry: created.reason === "unavailable" || created.reason === "error", reason: `library: ${created.reason}` };
      }
      const existing = await findGrantBySession(order.sessionId);
      if (existing === "error") return { ok: false, retry: true, reason: "library: lookup failed" };
      if (existing === null) continue; // removed between our insert and the lookup: try again
      // Already delivered: nothing to do, and nothing new to tell Ray.
      if (existing.emailSentAt) return { ok: true, nameFallback: false };
      const createdAt = Date.parse(existing.createdAt);
      if (!Number.isFinite(createdAt)) return { ok: false, retry: false, reason: STATUS_UNKNOWN };
      if (now.getTime() - createdAt <= UNSENT_GRANT_STALE_MS) return { ok: false, retry: true, reason: ANOTHER_DELIVERY };
      if (!(await deleteUnsentGrant(existing.id))) return { ok: false, retry: true, reason: "library: stale grant not removed" };
      replacing = true;
      continue;
    }

    const sent = await sendGuideCode({
      to: order.email,
      guideTitle: guide.title,
      code: formatCode(created.code),
      idempotencyKey: `guide-code:${created.grant.id}`,
      namePrinted: !nameFallback,
      replacesEarlier: replacing,
    });
    if (sent.sent) {
      const marked = await markGrantEmailed(created.grant.id, now);
      return marked ? { ok: true, nameFallback } : { ok: true, nameFallback, unmarked: true };
    }

    // Surely not sent: remove the code so a retry starts clean. Possibly sent:
    // keep it, so a code already in the buyer's inbox still opens.
    if (!AMBIGUOUS_EMAIL_FAILURES.has(sent.reason)) await deleteUnsentGrant(created.grant.id);
    return { ok: false, retry: emailFailureIsTransient(sent.reason, sent.error), reason: `email: ${sent.reason}` };
  }
  return { ok: false, retry: true, reason: "library: grant could not be made" };
}
