import { NextResponse, type NextRequest } from "next/server";
import { parseJoinCode } from "@/lib/partner-signup";
import { rateLimit, clientIp } from "@/lib/rate-limit";

/**
 * The shared rules of a printed referral link (/c/<code> for a church,
 * /s/<code> for a sharer): remember who sent the family in a cookie, then send
 * the family on. The first real referrer wins; a cookie that no longer names
 * one is replaced. A family never sees an error: a bad code, a busy moment or
 * an outage all still land on the target page, just without a referrer.
 */

/**
 * How long the browser keeps a followed link: 30 days, so a page that sends a
 * visitor through someone's link once cannot keep that family for good. The
 * server trusts the browser for this; it stores no visit time. Cookies set
 * before 18 Dec were given a year and keep it.
 */
export const REFERRAL_COOKIE_DAYS = 30;

/**
 * Visits per connection per minute. High on purpose: a whole congregation may
 * scan a handbill on one Wi-Fi at once, and each visit costs one indexed lookup.
 */
export const REFERRAL_VISITS_PER_MINUTE = 600;

/** Whether a code names a live referrer of this kind; null when that cannot be told right now. */
export type ReferrerCheck = (code: string) => Promise<boolean | null>;

export async function followReferral(req: NextRequest, input: {
  rawCode: string; cookie: string; target: string; kind: string; isReferrer: ReferrerCheck;
}): Promise<NextResponse> {
  const target = new URL(input.target, req.url);
  const go = () => {
    const res = NextResponse.redirect(target, 307);
    // It may carry a Set-Cookie: no shared cache may keep it.
    res.headers.set("Cache-Control", "no-store");
    return res;
  };

  const code = parseJoinCode(decoded(input.rawCode));
  if (!code) return go();
  const limit = await rateLimit(`${input.kind}-visit:${clientIp(req)}`, REFERRAL_VISITS_PER_MINUTE, 60_000);
  if (!limit.ok) {
    console.warn(`[${input.kind}-link] visit limit reached; family sent on without a referrer`);
    return go();
  }

  const check = async (c: string) => {
    try {
      return await input.isReferrer(c);
    } catch {
      console.error(`[${input.kind}-link] lookup failed`);
      return null;
    }
  };

  const held = readReferralCookie(req.cookies.get(input.cookie)?.value);
  if (held === code) return go();
  // Kept while it still names a referrer, or while that cannot be checked.
  if (held && (await check(held)) !== false) return go();

  if ((await check(code)) !== true) return go();
  const res = go();
  res.cookies.set(input.cookie, code, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: REFERRAL_COOKIE_DAYS * 24 * 60 * 60,
  });
  return res;
}

/** The code a referral cookie holds, or null when there is none or it cannot be one. */
export function readReferralCookie(value: string | undefined): string | null {
  return value ? parseJoinCode(value) : null;
}

function decoded(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return "";
  }
}
