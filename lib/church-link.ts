import { getSiteOrigin } from "@/lib/site";

/**
 * A church's own link for its families (/c/<code>) and its handbill. Safe for
 * the browser: the admin page builds these links too. The cookie that
 * remembers the church is in lib/church-cookie.ts, on the server only.
 */

/**
 * Visits to /c/<code> per connection per minute. High on purpose: a whole
 * congregation may scan the handbill on one church Wi-Fi at once, and each
 * visit costs one indexed lookup.
 */
export const CHURCH_VISITS_PER_MINUTE = 600;
/** Handbill downloads per connection per minute. Each one builds a PDF. */
export const HANDBILLS_PER_MINUTE = 10;

export function churchUrl(code: string): string {
  return `${getSiteOrigin()}/c/${code}`;
}

/** The address as printed under the QR: no scheme, so it reads and types easily. */
export function churchUrlForPrint(code: string): string {
  return churchUrl(code).replace(/^https?:\/\//, "");
}

export const HANDBILL_LAYOUTS = ["single", "two-up"] as const;
export type HandbillLayout = typeof HANDBILL_LAYOUTS[number];
export const HANDBILL_INKS = ["color", "bw"] as const;
export type HandbillInk = typeof HANDBILL_INKS[number];

export function handbillLayout(raw: string | null): HandbillLayout {
  return raw === "two-up" ? "two-up" : "single";
}

export function handbillInk(raw: string | null): HandbillInk {
  return raw === "bw" ? "bw" : "color";
}

export function handbillUrl(code: string, layout: HandbillLayout = "single", ink: HandbillInk = "color"): string {
  return `${getSiteOrigin()}/api/handbill/${code}?layout=${layout}&ink=${ink}`;
}
