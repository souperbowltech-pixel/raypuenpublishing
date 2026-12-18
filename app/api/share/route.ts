import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { CHURCH_COOKIE } from "@/lib/church-cookie";
import { emailConfigured, redactEmail, sendEmail } from "@/lib/email";
import { CONFIRM_DAYS, confirmExpiry, hashConfirmToken, newConfirmToken } from "@/lib/partner-confirm";
import { partnerByCode } from "@/lib/partner-store";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { readReferralCookie } from "@/lib/referral-cookie";
import { isLikelyBot } from "@/lib/school-requests";
import { startSharer } from "@/lib/sharer-store";
import {
  SHARER_SUBJECT, SHARE_CONFIRM_SUBJECT, shareConfirmText, shareConfirmUrl, sharerEmailText, validateSharer,
} from "@/lib/sharers";

export const dynamic = "force-dynamic";

const DAY_MS = 24 * 60 * 60_000;
/** Sign ups per connection per hour. */
const SHARES_PER_HOUR = 10;
/** Emails to one address per day: the form cannot flood an inbox. */
const SHARES_PER_ADDRESS_PER_DAY = 3;
/** All sign ups across the site per day: a ceiling for the email plan. */
const SHARES_PER_DAY = 300;
/** Each database step may take this long before the answer gives up on it. */
const STEP_TIMEOUT_MS = 8_000;

const SENT = "Check your inbox: we have sent you an email to get your own link. It can take a few minutes to arrive.";
const UNAVAILABLE = "We could not send your email right now. Please try again in a few minutes.";

function tooMany(retryAfter: number) {
  return NextResponse.json(
    { error: "Too many requests just now. Please try again later." },
    { status: 429, headers: { "Retry-After": String(retryAfter) } }
  );
}

/** The step's answer, or null when it fails or takes too long. */
async function within<T>(step: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([step, new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), STEP_TIMEOUT_MS); })]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The form on /share. A new or still pending address gets a confirm link; a
 * confirmed one gets its own link again ("I lost my link"). Both answer the
 * same, so the form tells a stranger nothing about who has signed up, and no
 * link ever appears in the answer: it reaches the inbox only.
 */
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const fields = body as Record<string, unknown>;

  // A bot gets the same answer as a person, so it learns nothing, and nothing is saved.
  if (isLikelyBot(fields)) {
    console.info("[share] honeypot filled; sign up dropped");
    return NextResponse.json({ success: true, message: SENT });
  }

  const parsed = validateSharer(fields);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error, field: parsed.field }, { status: 400 });
  if (!emailConfigured()) return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });

  const { name, email } = parsed.value;
  // One after the other, so an attempt already over one limit does not use up the next.
  const perConnection = await rateLimit(`share:${clientIp(req)}`, SHARES_PER_HOUR, 60 * 60_000);
  if (!perConnection.ok) return tooMany(perConnection.retryAfter);
  const perAddress = await rateLimit(`share-to:${email}`, SHARES_PER_ADDRESS_PER_DAY, DAY_MS, { whenUnavailable: "refuse" });
  if (!perAddress.ok) return tooMany(perAddress.retryAfter);
  const sitewide = await rateLimit("share-global", SHARES_PER_DAY, DAY_MS, { whenUnavailable: "refuse" });
  if (!sitewide.ok) {
    console.warn("[share] site-wide daily limit reached");
    return tooMany(sitewide.retryAfter);
  }

  // The church whose link brought this person, if any: their families count for it too.
  const churchCode = readReferralCookie(req.cookies.get(CHURCH_COOKIE)?.value);
  const church = churchCode ? await within(partnerByCode(churchCode)) : null;
  const churchId = church && church !== "missing" && church.level === "church" ? church.id : null;

  const token = newConfirmToken();
  const started = await within(startSharer({ name, email, partnerId: churchId, tokenHash: hashConfirmToken(token), expiresAt: confirmExpiry() }));
  if (!started) return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  const { sharer } = started;

  // Each attempt is its own email; the per-address limit above is what stops repeats.
  let result: Awaited<ReturnType<typeof sendEmail>> | null;
  try {
    result = await sendEmail(started.status === "pending"
      ? {
        to: sharer.email,
        subject: SHARE_CONFIRM_SUBJECT,
        text: shareConfirmText({ name: sharer.name, link: shareConfirmUrl(token), days: CONFIRM_DAYS }),
        fromName: "Puen Publishing",
        idempotencyKey: `share-confirm-${hashConfirmToken(token).slice(0, 32)}`,
      }
      : {
        to: sharer.email,
        subject: SHARER_SUBJECT,
        text: sharerEmailText({ name: sharer.name, code: sharer.code, churchName: sharer.churchName }),
        fromName: "Puen Publishing",
        idempotencyKey: `share-link-${sharer.id}-${randomUUID()}`,
      });
  } catch {
    result = null;
  }
  if (!result?.sent) {
    console.warn("[share] email not sent", result && !result.sent ? result.reason : "threw", redactEmail(sharer.email));
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
  return NextResponse.json({ success: true, message: SENT });
}
