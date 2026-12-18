import { createHash, randomBytes } from "node:crypto";
import { getSiteOrigin } from "@/lib/site";
import { LEVEL_LABEL, type PartnerLevel } from "@/lib/partners";

/**
 * The confirm link a body above gets when someone signs up under it (/confirm/<token>).
 *
 * The token is the credential: unguessable, used once, and only its SHA-256 is
 * stored, so reading the partners table cannot confirm anything.
 */

/** How long a confirm link works. After that Ray confirms from the admin page. */
export const CONFIRM_DAYS = 30;

/** Confirm attempts and page views per connection per minute. */
export const CONFIRMS_PER_MINUTE = 20;

const TOKEN_PATTERN = /^CF-[A-Za-z0-9_-]{43}$/;

export function newConfirmToken(): string {
  return `CF-${randomBytes(32).toString("base64url")}`;
}

export function hashConfirmToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** A token as it arrives in a link or form; null when it cannot be one, so the database is never asked. */
export function parseConfirmToken(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const token = raw.trim();
  return TOKEN_PATTERN.test(token) ? token : null;
}

export function confirmExpiry(now = Date.now()): string {
  return new Date(now + CONFIRM_DAYS * 24 * 60 * 60_000).toISOString();
}

export function confirmUrl(token: string): string {
  return `${getSiteOrigin()}/confirm/${token}`;
}

/** Fixed, so the free-text name of the new body stays out of the subject line. */
export const CONFIRM_SUBJECT = "Please confirm a new church network sign up";

/** The email to the body above. Plain text, read on any mail app. */
export function confirmEmailText(input: { name: string; level: PartnerLevel; ownerName: string; link: string }): string {
  return [
    `${input.name} has signed up as a ${LEVEL_LABEL[input.level]} under ${input.ownerName} in the Puen Publishing church network.`,
    "",
    "If it is really one of yours, please confirm it here:",
    input.link,
    "",
    `The link works once and for ${CONFIRM_DAYS} days. If you do not know them, you can ignore this email.`,
  ].join("\n");
}
