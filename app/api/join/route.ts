import { NextRequest, NextResponse } from "next/server";
import { LEVEL_LABEL } from "@/lib/partners";
import { LOOKUPS_PER_MINUTE, joinLevel, joinUrl, parseJoinCode, signupEmailText, signupNoticeText, validateSignup } from "@/lib/partner-signup";
import { CONFIRM_SUBJECT, confirmEmailText, confirmExpiry, confirmUrl, hashConfirmToken, newConfirmToken } from "@/lib/partner-confirm";
import { createPartner, partnerByCode } from "@/lib/partner-store";
import { churchUrl, handbillUrl } from "@/lib/church-link";
import { isLikelyBot } from "@/lib/school-requests";
import { emailConfigured, redactEmail, sendEmail } from "@/lib/email";
import { approvalRecipient } from "@/lib/notifications";
import { rateLimit, clientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const DAY_MS = 24 * 60 * 60_000;

/**
 * Sign up attempts per connection per hour. A Conference office may register
 * several churches from one desk, so this leaves room. Every attempt that
 * passes the field checks counts, including one refused as a duplicate.
 */
const SIGNUPS_PER_HOUR = 10;
/**
 * Attempts per link per day. A confirmed body's link may carry its whole list
 * (a Conference has tens of churches). A pending body's link works at once but
 * carries only a few, so one leaked link cannot grow a tree of spam bodies,
 * each with a fresh allowance of its own.
 */
const SIGNUPS_PER_CONFIRMED_LINK_PER_DAY = 50;
const SIGNUPS_PER_PENDING_LINK_PER_DAY = 5;
/** Emails to one address per day, so the form cannot be used to flood someone's inbox. */
const SIGNUPS_PER_ADDRESS_PER_DAY = 3;
/** All sign ups across the site per day: a ceiling for Ray's inbox and the email plan, whatever else is got around. */
const SIGNUPS_PER_DAY = 200;
/**
 * Confirm requests to one address per day. Several bodies may share an office
 * address, and each email carries a name a visitor typed; past this, Ray confirms.
 */
const CONFIRM_REQUESTS_PER_ADDRESS_PER_DAY = 10;

const NOT_A_LINK = "This sign up link is not valid. Please check it with the person who sent it to you.";
const FOR_FAMILIES = "This is a church's own link. It is for families, and nothing can register under it here.";
const UNAVAILABLE = "We could not complete your sign up right now. Please try again in a few minutes.";

function tooMany(retryAfter: number) {
  return NextResponse.json(
    { error: "Too many sign ups just now. Please try again later." },
    { status: 429, headers: { "Retry-After": String(retryAfter) } }
  );
}

/** The form on /join/<code>: one body signing itself up under the link's owner. */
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
    console.info("[join] honeypot filled; sign up dropped");
    return NextResponse.json({ success: true });
  }

  const code = parseJoinCode(fields.code);
  if (!code) return NextResponse.json({ error: NOT_A_LINK }, { status: 404 });

  const ip = clientIp(req);
  const lookups = await rateLimit(`join-lookup:${ip}`, LOOKUPS_PER_MINUTE, 60_000);
  if (!lookups.ok) return tooMany(lookups.retryAfter);

  const owner = await partnerByCode(code);
  if (owner === null) return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  if (owner === "missing") return NextResponse.json({ error: NOT_A_LINK }, { status: 404 });
  const level = joinLevel(owner.level);
  if (!level) return NextResponse.json({ error: FOR_FAMILIES }, { status: 404 });

  const parsed = validateSignup(fields, level);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error, field: parsed.field }, { status: 400 });
  }

  const contactEmail = parsed.value.contactEmail!;
  // One after the other, so an attempt already over one limit does not use up the next.
  // The shared counts refuse when they cannot be checked: these guard email sent to strangers.
  const perConnection = await rateLimit(`join:${ip}`, SIGNUPS_PER_HOUR, 60 * 60_000);
  if (!perConnection.ok) return tooMany(perConnection.retryAfter);
  const perAddress = await rateLimit(`join-to:${contactEmail}`, SIGNUPS_PER_ADDRESS_PER_DAY, DAY_MS, { whenUnavailable: "refuse" });
  if (!perAddress.ok) return tooMany(perAddress.retryAfter);
  const linkLimit = owner.status === "pending" ? SIGNUPS_PER_PENDING_LINK_PER_DAY : SIGNUPS_PER_CONFIRMED_LINK_PER_DAY;
  const perLink = await rateLimit(`join-code:${code}`, linkLimit, DAY_MS, { whenUnavailable: "refuse" });
  if (!perLink.ok) return tooMany(perLink.retryAfter);
  const sitewide = await rateLimit("join-global", SIGNUPS_PER_DAY, DAY_MS, { whenUnavailable: "refuse" });
  if (!sitewide.ok) return tooMany(sitewide.retryAfter);

  // Only a confirmed body above can vouch for a newcomer, and only by email; otherwise Ray confirms.
  let askOwner = emailConfigured() && owner.status === "confirmed" && Boolean(owner.contactEmail);
  if (askOwner) {
    const perOwner = await rateLimit(
      `join-confirm-to:${owner.contactEmail!.toLowerCase()}`, CONFIRM_REQUESTS_PER_ADDRESS_PER_DAY, DAY_MS, { whenUnavailable: "refuse" }
    );
    askOwner = perOwner.ok;
  }
  // A token is made only when someone will hold it: no live credential sits unused.
  const token = askOwner ? newConfirmToken() : null;
  const created = await createPartner({
    ...parsed.value, level, parentId: owner.id, status: "pending",
    ...(token ? { confirm: { tokenHash: hashConfirmToken(token), expiresAt: confirmExpiry() } } : {}),
  });
  if (!created.ok) {
    if (created.reason === "duplicate") {
      return NextResponse.json({
        error: "This name is already registered here. If it is yours, please ask whoever registered it for its link.",
        field: "name",
      }, { status: 409 });
    }
    // The owner was removed between opening the page and sending it.
    if (created.reason === "parent-missing") return NextResponse.json({ error: NOT_A_LINK }, { status: 404 });
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }

  // A church's own link is for its families; every other level's is for the level below.
  const link = level === "church" ? churchUrl(created.code) : joinUrl(created.code);
  const handbill = level === "church" ? handbillUrl(created.code) : undefined;
  // The body is saved and its link is on screen, so the emails are best effort:
  // a failure must not turn a sign up into an error that invites a duplicate.
  if (emailConfigured()) {
    const [toContact, toRay, toOwner] = await Promise.allSettled([
      sendEmail({
        to: contactEmail,
        // A fixed subject: the free-text name stays out of the line a stranger's inbox shows first.
        subject: "Your Puen Publishing church network link",
        text: signupEmailText({ name: parsed.value.name, level, ownerName: owner.name, link, handbill }),
        fromName: "Puen Publishing",
        idempotencyKey: `join-link-${created.id}`,
      }),
      sendEmail({
        to: approvalRecipient(),
        subject: `New ${LEVEL_LABEL[level]} signed up: ${parsed.value.name}`,
        text: signupNoticeText({
          name: parsed.value.name, level, ownerName: owner.name, contactName: parsed.value.contactName!, ownerAsked: askOwner,
        }),
        replyTo: contactEmail,
        fromName: "Puen Publishing",
        idempotencyKey: `join-notice-${created.id}`,
      }),
      token
        ? sendEmail({
          to: owner.contactEmail!,
          subject: CONFIRM_SUBJECT,
          text: confirmEmailText({ name: parsed.value.name, level, ownerName: owner.name, link: confirmUrl(token) }),
          // A doubt about the newcomer must reach Ray, never the newcomer's own (typed) address.
          replyTo: approvalRecipient(),
          fromName: "Puen Publishing",
          idempotencyKey: `join-confirm-${created.id}`,
        })
        : Promise.resolve({ sent: true as const }),
    ]);
    if (toContact.status === "rejected" || !toContact.value.sent) {
      console.warn("[join] link email not sent", toContact.status === "fulfilled" && !toContact.value.sent ? toContact.value.reason : "threw", redactEmail(contactEmail));
    }
    if (toRay.status === "rejected" || !toRay.value.sent) {
      console.warn("[join] notice to Ray not sent", toRay.status === "fulfilled" && !toRay.value.sent ? toRay.value.reason : "threw");
    }
    if (toOwner.status === "rejected" || !toOwner.value.sent) {
      console.warn("[join] confirm request not sent", toOwner.status === "fulfilled" && !toOwner.value.sent ? toOwner.value.reason : "threw");
    }
  }

  return NextResponse.json({ success: true, name: parsed.value.name, level, link, ...(handbill ? { handbill } : {}) });
}
