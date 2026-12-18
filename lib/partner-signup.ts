import { getSiteOrigin } from "@/lib/site";
import {
  CHILD_LEVEL, LEVEL_LABEL, PARTNER_CODE_ALPHABET, PARTNER_CODE_LENGTH, validatePartnerFields,
  type Invalid, type PartnerFields, type PartnerLevel,
} from "@/lib/partners";

/**
 * The rules for signing a body up through another body's link (/join/<code>).
 *
 * The link's owner decides the level: a Division's link registers Unions, a
 * Union's registers Conferences, a Conference's registers churches. The visitor
 * never picks a level or a parent. A church's own code is for families (a later
 * part), so it registers nothing.
 */

const CODE_CHARS = new Set(PARTNER_CODE_ALPHABET);

/** Link lookups per connection per minute, page and form together, before the database is asked. */
export const LOOKUPS_PER_MINUTE = 60;

/** A code as typed or read off paper: case and spaces forgiven, anything else refused. Null when it cannot be a code. */
export function parseJoinCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.replace(/[\s-]/g, "").toUpperCase();
  if (code.length !== PARTNER_CODE_LENGTH) return null;
  for (const ch of code) if (!CODE_CHARS.has(ch)) return null;
  return code;
}

/** What registers through a link owned by a body of `ownerLevel`; null for a church. */
export function joinLevel(ownerLevel: PartnerLevel): PartnerLevel | null {
  return CHILD_LEVEL[ownerLevel];
}

/** The full sign up link for a body's code, always on our own domain. */
export function joinUrl(code: string): string {
  return `${getSiteOrigin()}/join/${code}`;
}

/**
 * A sign up's fields. The same rules as Ray's form, except that a contact name
 * and email are required: the new body's own link is sent to that address.
 */
export function validateSignup(body: Record<string, unknown>, level: PartnerLevel): { ok: true; value: PartnerFields } | Invalid {
  const checked = validatePartnerFields(body, level);
  if (!checked.ok) return checked;
  if (!checked.value.contactName) {
    return { ok: false, field: "contactName", error: "Please enter the name of the person we should contact." };
  }
  if (!checked.value.contactEmail) {
    return { ok: false, field: "contactEmail", error: "Please enter an email address, so we can send you your own link." };
  }
  return checked;
}

/**
 * The email that carries a new body's own link. Plain text, read on any mail app.
 * A church's link is its family link, and `handbill` is where its print-ready handbill is.
 */
export function signupEmailText(input: {
  name: string; level: PartnerLevel; ownerName: string; link: string; handbill?: string;
  /** Signed up through a sharer's link: no body above it, so it names the sharer instead. */
  broughtInBy?: string;
}): string {
  const next = CHILD_LEVEL[input.level];
  return [
    input.broughtInBy
      ? `${input.name} is now registered as a ${LEVEL_LABEL[input.level]} in the Puen Publishing church network, brought in by ${input.broughtInBy}.`
      : `${input.name} is now registered as a ${LEVEL_LABEL[input.level]} under ${input.ownerName} in the Puen Publishing church network.`,
    "",
    next ? "Your own link:" : "Your church's own link for families:",
    input.link,
    "",
    next
      ? `Send this link to each ${LEVEL_LABEL[next]} under you. Each one that signs up through it is placed under ${input.name}.`
      : `Share it with your families. Each family that comes through it is counted for ${input.name}.`,
    ...(!next && input.handbill
      ? ["", "Your print-ready handbill, with this link as its QR code, can be downloaded here once your church is confirmed:", input.handbill]
      : []),
    "",
    "Your registration is saved as pending until it is confirmed.",
  ].join("\n");
}

/**
 * Ray's notice of a new sign up. No contact address is copied into it beyond
 * the reply-to. `ownerAsked` says whether the body above was emailed to confirm it.
 */
export function signupNoticeText(input: { name: string; level: PartnerLevel; ownerName: string; contactName: string; ownerAsked: boolean }): string {
  return [
    `A new ${LEVEL_LABEL[input.level]} signed up through the link of ${input.ownerName}.`,
    "",
    `Name: ${input.name}`,
    `Contact: ${input.contactName}`,
    "",
    "It is marked Pending on the Church network page of the admin site. Reply to this email to reach the contact.",
    input.ownerAsked
      ? `${input.ownerName} was emailed to confirm it. You can also confirm it yourself on that page.`
      : "Please confirm it on that page when you know it is genuine.",
  ].join("\n");
}
