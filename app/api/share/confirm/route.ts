import { NextRequest, NextResponse } from "next/server";
import { emailConfigured, sendEmail } from "@/lib/email";
import { approvalRecipient } from "@/lib/notifications";
import { CONFIRMS_PER_MINUTE, hashConfirmToken, parseConfirmToken } from "@/lib/partner-confirm";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { confirmSharer } from "@/lib/sharer-store";
import { SHARER_SUBJECT, sharerChurchUrl, sharerEmailText, sharerHandbills, sharerNoticeText, sharerUrl } from "@/lib/sharers";

export const dynamic = "force-dynamic";

const NOT_VALID = "This link was already used or is no longer valid. If you have confirmed already, your own link is in your inbox; otherwise please sign up again.";

/**
 * The button on /share/confirm/<token>: the inbox owner confirms. Only now
 * does the sharer's link work; it is answered here and emailed, and Ray is told.
 * The page only asks; this POST decides, so a mail scanner cannot confirm.
 */
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const token = parseConfirmToken(body && typeof body === "object" ? (body as Record<string, unknown>).token : undefined);
  if (!token) return NextResponse.json({ error: NOT_VALID }, { status: 404 });

  const limit = await rateLimit(`share-confirm:${clientIp(req)}`, CONFIRMS_PER_MINUTE, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many attempts just now. Please try again in a minute." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter) } }
    );
  }

  const sharer = await confirmSharer(hashConfirmToken(token));
  if (sharer === null) return NextResponse.json({ error: "This could not be confirmed right now. Please try again in a few minutes." }, { status: 503 });
  if (sharer === "missing") return NextResponse.json({ error: NOT_VALID }, { status: 404 });

  // Confirmed and shown on screen, so the emails are a copy and a notice: best effort.
  if (emailConfigured()) {
    const [toSharer, toRay] = await Promise.allSettled([
      sendEmail({
        to: sharer.email,
        subject: SHARER_SUBJECT,
        text: sharerEmailText({ name: sharer.name, code: sharer.code, churchName: sharer.churchName }),
        fromName: "Puen Publishing",
        idempotencyKey: `share-link-${sharer.id}`,
      }),
      sendEmail({
        to: approvalRecipient(),
        subject: "New sharer confirmed",
        text: sharerNoticeText({ name: sharer.name, churchName: sharer.churchName }),
        replyTo: sharer.email,
        fromName: "Puen Publishing",
        idempotencyKey: `share-notice-${sharer.id}`,
      }),
    ]);
    if (toSharer.status === "rejected" || !toSharer.value.sent) console.warn("[share] link copy not sent");
    if (toRay.status === "rejected" || !toRay.value.sent) console.warn("[share] notice to Ray not sent");
  }

  return NextResponse.json({
    success: true,
    name: sharer.name,
    link: sharerUrl(sharer.code),
    churchLink: sharerChurchUrl(sharer.code),
    handbills: sharerHandbills(sharer.code).map(([label, href]) => ({ label, href })),
  });
}
