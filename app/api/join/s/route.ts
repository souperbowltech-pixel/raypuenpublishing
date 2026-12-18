import { NextRequest, NextResponse } from "next/server";
import { churchUrl, handbillUrl } from "@/lib/church-link";
import { emailConfigured, redactEmail, sendEmail } from "@/lib/email";
import {
  DAY_MS, NOT_A_LINK, SIGNUPS_PER_ADDRESS_PER_DAY, SIGNUPS_PER_DAY, SIGNUPS_PER_HOUR, SIGNUPS_PER_SHARER_LINK_PER_DAY, UNAVAILABLE,
} from "@/lib/join-limits";
import { approvalRecipient } from "@/lib/notifications";
import { LOOKUPS_PER_MINUTE, parseJoinCode, signupEmailText, signupNoticeText, validateSignup } from "@/lib/partner-signup";
import { churchesNamed, createPartner } from "@/lib/partner-store";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { isLikelyBot } from "@/lib/school-requests";
import { sharerByCode } from "@/lib/sharer-store";

export const dynamic = "force-dynamic";

function tooMany(retryAfter: number) {
  return NextResponse.json(
    { error: "Too many sign ups just now. Please try again later." },
    { status: 429, headers: { "Retry-After": String(retryAfter) } }
  );
}

/**
 * The form on /join/s/<code>: a church signs up through a sharer's link. It
 * sits with no Conference above it, pending until Ray confirms it, and records
 * the sharer as the one who brought it in (who then stands in for the missing
 * Conference on its sales). The sharer cannot confirm it.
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
    console.info("[join/s] honeypot filled; sign up dropped");
    return NextResponse.json({ success: true });
  }

  const code = parseJoinCode(fields.code);
  if (!code) return NextResponse.json({ error: NOT_A_LINK }, { status: 404 });

  const ip = clientIp(req);
  const lookups = await rateLimit(`join-lookup:${ip}`, LOOKUPS_PER_MINUTE, 60_000);
  if (!lookups.ok) return tooMany(lookups.retryAfter);

  const sharer = await sharerByCode(code);
  if (sharer === null) return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  if (sharer === "missing") return NextResponse.json({ error: NOT_A_LINK }, { status: 404 });

  const parsed = validateSignup(fields, "church");
  if (!parsed.ok) return NextResponse.json({ error: parsed.error, field: parsed.field }, { status: 400 });

  const contactEmail = parsed.value.contactEmail!;
  // Shared with /api/join, one after the other, refusing when a shared count cannot be checked.
  const perConnection = await rateLimit(`join:${ip}`, SIGNUPS_PER_HOUR, 60 * 60_000);
  if (!perConnection.ok) return tooMany(perConnection.retryAfter);
  const perAddress = await rateLimit(`join-to:${contactEmail}`, SIGNUPS_PER_ADDRESS_PER_DAY, DAY_MS, { whenUnavailable: "refuse" });
  if (!perAddress.ok) return tooMany(perAddress.retryAfter);
  const perLink = await rateLimit(`join-sharer:${code}`, SIGNUPS_PER_SHARER_LINK_PER_DAY, DAY_MS, { whenUnavailable: "refuse" });
  if (!perLink.ok) return tooMany(perLink.retryAfter);
  const sitewide = await rateLimit("join-global", SIGNUPS_PER_DAY, DAY_MS, { whenUnavailable: "refuse" });
  if (!sitewide.ok) return tooMany(sitewide.retryAfter);

  // Parentless churches have no unique name, so Ray is told about a likely copy before he confirms.
  const sameName = await churchesNamed(parsed.value.name);
  const created = await createPartner({
    ...parsed.value, countries: [], level: "church", parentId: null, status: "pending", broughtInBy: sharer.id,
  });
  if (!created.ok) return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });

  const link = churchUrl(created.code);
  const handbill = handbillUrl(created.code);
  // The church is saved and its link is on screen, so the emails are best effort.
  if (emailConfigured()) {
    const [toContact, toRay] = await Promise.allSettled([
      sendEmail({
        to: contactEmail,
        subject: "Your Puen Publishing church network link",
        text: signupEmailText({ name: parsed.value.name, level: "church", ownerName: sharer.name, link, handbill, broughtInBy: sharer.name }),
        fromName: "Puen Publishing",
        idempotencyKey: `join-link-${created.id}`,
      }),
      sendEmail({
        to: approvalRecipient(),
        subject: `New Church or school brought in by ${sharer.name}: ${parsed.value.name}`,
        text: [
          signupNoticeText({
            name: parsed.value.name, level: "church", ownerName: `${sharer.name} (a sharer)`, contactName: parsed.value.contactName!, ownerAsked: false,
          }),
          "",
          `Brought in by: ${sharer.name}, sharer link ${sharer.code}.`,
          ...(contactEmail === sharer.email ? ["Please check: the church's contact email is the sharer's own."] : []),
          ...(sameName === null
            ? ["The site could not check whether a church with this name already exists."]
            : sameName > 0 ? [`Please check: ${sameName === 1 ? "a church" : `${sameName} churches`} with this name already exist${sameName === 1 ? "s" : ""} in the network.`] : []),
        ].join("\n"),
        replyTo: contactEmail,
        fromName: "Puen Publishing",
        idempotencyKey: `join-notice-${created.id}`,
      }),
    ]);
    if (toContact.status === "rejected" || !toContact.value.sent) {
      console.warn("[join/s] link email not sent", toContact.status === "fulfilled" && !toContact.value.sent ? toContact.value.reason : "threw", redactEmail(contactEmail));
    }
    if (toRay.status === "rejected" || !toRay.value.sent) {
      console.warn("[join/s] notice to Ray not sent", toRay.status === "fulfilled" && !toRay.value.sent ? toRay.value.reason : "threw");
    }
  }

  return NextResponse.json({ success: true, name: parsed.value.name, level: "church", link, handbill });
}
