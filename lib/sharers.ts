import { getSiteOrigin } from "@/lib/site";
import { normalizeEmail } from "@/lib/family";

/**
 * Sharers: anyone who registers at /share, confirms their email, and gets
 * their own link (/s/<code>) and handbill. Server only (it reads lib/family).
 */

export const SHARER_NAME_MIN = 2;
export const SHARER_NAME_MAX = 60;
/** Accents are fine; a pile of combining marks on one name is not. */
const MAX_MARKS = 12;

export type SharerFields = { name: string; email: string };
export type SharerInvalid = { ok: false; field: "name" | "email"; error: string };

/**
 * Words of letters, each may end in a full stop ("Jr.") and be joined by a
 * space, hyphen or apostrophe. No digits, no "word.word" (so nothing reads as
 * a web address on a printed handbill), no markup.
 */
const NAME = /^\p{L}[\p{L}\p{M}]*\.?(?:(?: |-|')\p{L}[\p{L}\p{M}]*\.?)*$/u;

/** A sign up's fields, as the database will check them again. */
export function validateSharer(body: Record<string, unknown>): { ok: true; value: SharerFields } | SharerInvalid {
  const name = typeof body.name === "string" ? body.name.normalize("NFC").replace(/\s+/g, " ").trim() : "";
  const marks = name.match(/\p{M}/gu)?.length ?? 0;
  if (name.length < SHARER_NAME_MIN || name.length > SHARER_NAME_MAX || marks > MAX_MARKS || !NAME.test(name)) {
    return { ok: false, field: "name", error: `Please enter your name in letters only, ${SHARER_NAME_MIN} to ${SHARER_NAME_MAX} characters.` };
  }
  const email = normalizeEmail(body.email);
  if (!email.ok) return { ok: false, field: "email", error: email.error };
  return { ok: true, value: { name, email: email.value } };
}

export function sharerUrl(code: string): string {
  return `${getSiteOrigin()}/s/${code}`;
}

/** The address as printed under the QR: no scheme, so it reads and types easily. */
export function sharerUrlForPrint(code: string): string {
  return sharerUrl(code).replace(/^https?:\/\//, "");
}

export function sharerHandbillUrl(code: string, layout: "single" | "two-up" = "single", ink: "color" | "bw" = "color"): string {
  return `${getSiteOrigin()}/api/handbill/s/${code}?layout=${layout}&ink=${ink}`;
}

/** The four print forms of a sharer's handbill, as label and link. */
export function sharerHandbills(code: string): [string, string][] {
  return [
    ["Colour", sharerHandbillUrl(code, "single", "color")],
    ["Black and white", sharerHandbillUrl(code, "single", "bw")],
    ["Two per page, colour", sharerHandbillUrl(code, "two-up", "color")],
    ["Two per page, black and white", sharerHandbillUrl(code, "two-up", "bw")],
  ];
}

/** A sharer's link for churches: a church signs up through it, brought in by them (N9). */
export function sharerChurchUrl(code: string): string {
  return `${getSiteOrigin()}/join/s/${code}`;
}

export function shareConfirmUrl(token: string): string {
  return `${getSiteOrigin()}/share/confirm/${token}`;
}

export const SHARE_CONFIRM_SUBJECT = "Please confirm your email for your Puen Publishing link";
export const SHARER_SUBJECT = "Your own Puen Publishing link";

/** The first email: confirm the address before any link exists. */
export function shareConfirmText(input: { name: string; link: string; days: number }): string {
  return [
    `Hello ${input.name},`,
    "",
    "Please confirm your email to get your own link and handbill for The Neighborhood Chronicles:",
    input.link,
    "",
    `The link works once and for ${input.days} days. If you did not ask for this, you can ignore this email.`,
  ].join("\n");
}

/** The email with the sharer's own link and handbill, sent once they confirm and again on request. */
export function sharerEmailText(input: { name: string; code: string; churchName: string | null }): string {
  return [
    `Hello ${input.name},`,
    "",
    "Here is your own link for The Neighborhood Chronicles:",
    sharerUrl(input.code),
    "",
    "Share it with families. Each family that comes through it is counted for you"
      + (input.churchName ? ` and for ${input.churchName}.` : "."),
    "",
    "Your print-ready handbill, with this link as its QR code:",
    ...sharerHandbills(input.code).map(([label, href]) => `${label}: ${href}`),
    "",
    "If a church wants to join through you, send it this link. It is registered as brought in by you:",
    sharerChurchUrl(input.code),
    "",
    "If you did not ask for this, you can ignore this email.",
  ].join("\n");
}

/** Ray's notice of a newly confirmed sharer. No address is copied into it beyond the reply-to. */
export function sharerNoticeText(input: { name: string; churchName: string | null }): string {
  return [
    `${input.name} confirmed their email and has a personal share link.`,
    input.churchName ? `They came through the link of ${input.churchName}.` : "They did not come through a church link.",
    "",
    "They are listed under Sharers on the Church network page of the admin site. Reply to this email to reach them.",
  ].join("\n");
}
