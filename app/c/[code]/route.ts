import { NextRequest, NextResponse } from "next/server";
import { CHURCH_COOKIE, CHURCH_COOKIE_DAYS, readChurchCookie } from "@/lib/church-cookie";
import { CHURCH_VISITS_PER_MINUTE } from "@/lib/church-link";
import { parseJoinCode } from "@/lib/partner-signup";
import { partnerByCode, type LinkOwner } from "@/lib/partner-store";
import { rateLimit, clientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * /c/<code>: a church's own link for its families, printed as the handbill's
 * QR. It remembers the church and sends the family on to the free kit. A
 * family never sees an error here: a bad or unknown code, a busy moment or a
 * database outage all still land on the kit page, just without a church.
 */
export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const target = new URL("/welcome?ref=church", req.url);
  const go = () => {
    const res = NextResponse.redirect(target, 307);
    // It may carry a Set-Cookie: no shared cache may keep it.
    res.headers.set("Cache-Control", "no-store");
    return res;
  };

  const code = parseJoinCode(decoded(params.code));
  if (!code) return go();
  const limit = await rateLimit(`church-visit:${clientIp(req)}`, CHURCH_VISITS_PER_MINUTE, 60_000);
  if (!limit.ok) {
    console.warn("[church-link] visit limit reached; family sent on without a church");
    return go();
  }

  // The first real church a family came through stays theirs. A cookie that no
  // longer names a church (removed, never one, or unreadable) does not.
  const held = readChurchCookie(req.cookies.get(CHURCH_COOKIE)?.value);
  if (held === code) return go();
  if (held) {
    const current = await lookup(held);
    if (current === null || (current !== "missing" && current.level === "church")) return go();
  }

  const church = await lookup(code);
  if (!church || church === "missing" || church.level !== "church") return go();

  const res = go();
  res.cookies.set(CHURCH_COOKIE, code, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: CHURCH_COOKIE_DAYS * 24 * 60 * 60,
  });
  return res;
}

/** The store does not throw, but a family's redirect must never depend on that. */
async function lookup(code: string): Promise<LinkOwner | "missing" | null> {
  try {
    return await partnerByCode(code);
  } catch {
    console.error("[church-link] lookup failed");
    return null;
  }
}

function decoded(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return "";
  }
}
