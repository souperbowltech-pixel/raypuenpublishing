import { NextRequest, NextResponse } from "next/server";
import { CONFIRMS_PER_MINUTE, hashConfirmToken, parseConfirmToken } from "@/lib/partner-confirm";
import { confirmPartner } from "@/lib/partner-store";
import { rateLimit, clientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const NOT_VALID = "This confirm link was already used or is no longer valid. Nothing more is needed from you.";

/**
 * The Confirm button on /confirm/<token>: the body above vouches for a pending
 * sign up. The page only asks; this POST decides, so a mail scanner or a link
 * preview, which only ever fetch the page, cannot confirm anything.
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

  // Shared with the page. A token cannot be guessed, so if the shared count is down
  // this falls back to a count per server rather than locking real people out.
  const limit = await rateLimit(`confirm:${clientIp(req)}`, CONFIRMS_PER_MINUTE, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many attempts just now. Please try again in a minute." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter) } }
    );
  }

  const result = await confirmPartner({ tokenHash: hashConfirmToken(token) });
  if (result === "confirmed") return NextResponse.json({ success: true });
  if (result === "unavailable") {
    return NextResponse.json({ error: "This could not be confirmed right now. Please try again in a few minutes." }, { status: 503 });
  }
  return NextResponse.json({ error: NOT_VALID }, { status: 404 });
}
