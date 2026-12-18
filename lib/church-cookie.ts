import { parseJoinCode } from "@/lib/partner-signup";

/**
 * The first church a family arrives through (/c/<code>) is remembered in this
 * cookie, so its kit request (and, from N6, its orders) can be credited to that
 * church. The code is public; it only says which church to look up again.
 */

export const CHURCH_COOKIE = "puen_church";
export const CHURCH_COOKIE_DAYS = 365;

/** The church code a cookie holds, or null when there is none or it cannot be one. */
export function readChurchCookie(value: string | undefined): string | null {
  return value ? parseJoinCode(value) : null;
}
