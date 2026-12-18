import { REFERRAL_COOKIE_DAYS, readReferralCookie } from "@/lib/referral-cookie";

/**
 * The first church a family arrives through (/c/<code>) and the first sharer
 * (/s/<code>) are remembered in these cookies, so the family's kit request
 * (and, from N6, its orders) can be credited to them. Each holds only a public
 * code, which is looked up again before anything is credited.
 */

export const CHURCH_COOKIE = "puen_church";
export const SHARER_COOKIE = "puen_sharer";
export const CHURCH_COOKIE_DAYS = REFERRAL_COOKIE_DAYS;

/** The church code a cookie holds, or null when there is none or it cannot be one. */
export const readChurchCookie = readReferralCookie;
