import { NextRequest } from "next/server";
import { isLikelyBot, validateReservation } from "@/lib/reservations";
import { notifyReservation, saveReservation } from "@/lib/reservation-store";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { campaignJson, readCampaignJson } from "@/lib/campaign-http";
import { isStripeTestMode } from "@/lib/stripe";

export const dynamic = "force-dynamic";

/**
 * Saved reservations per connection per hour. A church or school hall often
 * shares one connection, and Ray's notices reach whole congregations, so this
 * is generous. Only valid reservations count: a typo must never lock anyone out.
 */
const RESERVATIONS_PER_HOUR = 30;

/**
 * Emails to Ray per hour, across every connection. Past this, reservations are
 * still saved and listed on /admin, but Ray's inbox is not flooded.
 */
const OWNER_EMAILS_PER_HOUR = 60;

/** The "Reserve your copy" form shown in place of the buy box while payments are in test mode. */
export async function POST(req: NextRequest) {
  // Same origin, JSON only, size and time bounded: a cross-site form cannot post here.
  const parsed = await readCampaignJson(req);
  if (!parsed.ok) return parsed.response;
  const fields = parsed.body;

  // Once payments are live the pages show the buy box again; an old tab or a bot
  // must not keep adding reservations Ray could mistake for orders.
  if (!isStripeTestMode()) {
    return campaignJson({ error: "Ordering is open. Please order your copy from the book page." }, 409);
  }

  // A bot gets the same answer as a person, so it learns nothing, and nothing is saved.
  if (isLikelyBot(fields)) {
    console.info("[reservations] honeypot filled; reservation dropped");
    return campaignJson({ success: true });
  }

  const result = validateReservation(fields);
  if (!result.ok) return campaignJson({ error: result.error, field: result.field }, 400);

  const limit = await rateLimit(`reserve:${clientIp(req)}`, RESERVATIONS_PER_HOUR, 60 * 60_000);
  if (!limit.ok) {
    return campaignJson(
      { error: "Too many reservations from this connection. Please try again later." },
      429,
      { "Retry-After": String(limit.retryAfter) }
    );
  }

  const saved = await saveReservation(result.value);
  if (!saved.ok) {
    return campaignJson({ error: "We could not save your reservation right now. Please try again in a few minutes." }, 503);
  }

  // Ray hears about new reservations only; a repeat changed nothing. The row is
  // saved, so the parent is answered with success whatever the email does.
  if (saved.created) {
    const owner = await rateLimit("reserve:owner-email", OWNER_EMAILS_PER_HOUR, 60 * 60_000);
    if (!owner.ok) {
      console.warn("[reservations] owner email cap reached; reservation saved without an email");
    } else {
      try {
        await notifyReservation(result.value);
      } catch (err) {
        console.error("[reservations] notification threw", err instanceof Error ? err.message : "unknown");
      }
    }
  }
  return campaignJson({ success: true });
}
