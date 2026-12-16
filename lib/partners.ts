import { randomBytes } from "node:crypto";
import { normalizeEmail } from "@/lib/family";
import { LEVEL_LABEL, PARENT_LEVEL, mayStandAlone, type PartnerField, type PartnerLevel } from "@/lib/partner-levels";

/**
 * The rules for one record of the church network (the levels themselves are
 * in lib/partner-levels.ts, which the browser can load).
 *
 * A body sits directly under the level above it: a Union under a Division, a
 * Conference under a Union, and so on. A church may also stand alone, for a
 * church of another denomination with no Conference above it (Ray, 9 Dec).
 * The database enforces the same rules (migration 20261214); these give Ray a
 * plain message before a write is tried.
 */

export {
  PARTNER_LEVELS, LEVEL_LABEL, LEVEL_PLURAL, PARENT_LEVEL, CHILD_LEVEL, mayStandAlone, isPartnerLevel,
  PARTNER_STATUSES, type PartnerLevel, type PartnerStatus, type Partner,
} from "@/lib/partner-levels";

export const NAME_MAX = 120;
export const CONTACT_NAME_MAX = 100;
export const COUNTRIES_MAX = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/**
 * Control characters never belong in a name, nor invisible ones (zero-width
 * spaces, text-direction overrides) that could make one name look like
 * another. Everything else, in any script, does. Tabs and line breaks count as spaces.
 */
function hasControl(text: string): boolean {
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (ch === "\t" || ch === "\n" || ch === "\r") continue;
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f)) return true;
    if ((c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069) || c === 0xfeff) return true;
  }
  return false;
}

/** Trimmed, inner runs of spaces made single. Null when empty or not text. */
function cleanText(raw: unknown, max: number, min = 1): string | null {
  if (typeof raw !== "string" || hasControl(raw)) return null;
  const text = raw.replace(/\s+/g, " ").trim();
  // Counted in characters, as the database counts them, not in UTF-16 units.
  const length = [...text].length;
  return length >= min && length <= max ? text : null;
}

export type Field = PartnerField;
export type Invalid = { ok: false; field: Field; error: string };

export interface PartnerFields {
  name: string;
  countries: string[];
  contactName: string | null;
  contactEmail: string | null;
}

/**
 * Name, countries and contact, shared by adding and editing. `level` decides
 * whether countries are allowed: only a Division has a territory.
 */
export function validatePartnerFields(body: Record<string, unknown>, level: PartnerLevel): { ok: true; value: PartnerFields } | Invalid {
  const name = cleanText(body.name, NAME_MAX, 2);
  if (!name) return { ok: false, field: "name", error: `Please enter a name of 2 to ${NAME_MAX} characters.` };

  let countries: string[] = [];
  if (body.countries !== undefined && body.countries !== null && body.countries !== "") {
    const raw = Array.isArray(body.countries) ? body.countries : typeof body.countries === "string" ? body.countries.split(/[\s,]+/) : null;
    if (!raw || raw.some((c) => typeof c !== "string")) {
      return { ok: false, field: "countries", error: "Please list countries as two-letter codes, for example US, CA." };
    }
    countries = Array.from(new Set((raw as string[]).map((c) => c.trim().toUpperCase()).filter(Boolean)));
    if (countries.some((c) => !/^[A-Z]{2}$/.test(c)) || countries.length > COUNTRIES_MAX) {
      return { ok: false, field: "countries", error: "Please list countries as two-letter codes, for example US, CA." };
    }
  }
  if (countries.length > 0 && level !== "division") {
    return { ok: false, field: "countries", error: "Only a Division has countries." };
  }

  let contactName: string | null = null;
  if (typeof body.contactName === "string" && body.contactName.trim()) {
    contactName = cleanText(body.contactName, CONTACT_NAME_MAX);
    if (!contactName) return { ok: false, field: "contactName", error: `Please keep the contact name under ${CONTACT_NAME_MAX} characters.` };
  } else if (body.contactName !== undefined && body.contactName !== null && typeof body.contactName !== "string") {
    return { ok: false, field: "contactName", error: "Please enter the contact's name as text." };
  }

  let contactEmail: string | null = null;
  if (typeof body.contactEmail === "string" && body.contactEmail.trim()) {
    const email = normalizeEmail(body.contactEmail);
    if (!email.ok) return { ok: false, field: "contactEmail", error: "Please enter a valid email address, or leave it empty." };
    contactEmail = email.value;
  } else if (body.contactEmail !== undefined && body.contactEmail !== null && typeof body.contactEmail !== "string") {
    return { ok: false, field: "contactEmail", error: "Please enter a valid email address, or leave it empty." };
  }

  return { ok: true, value: { name, countries, contactName, contactEmail } };
}

/** Whether a body of `level` may have `parentId` (null for none), before its level is looked up. */
export function checkParentPresence(level: PartnerLevel, parentId: string | null): Invalid | null {
  if (parentId === null) {
    return mayStandAlone(level)
      ? null
      : { ok: false, field: "parentId", error: `A ${LEVEL_LABEL[level]} must sit under a ${LEVEL_LABEL[PARENT_LEVEL[level]!]}.` };
  }
  if (level === "general_conference") return { ok: false, field: "parentId", error: "The General Conference has nothing above it." };
  return null;
}

/** A parent id from a request: a uuid, or null for "none". Undefined means it was not valid. */
export function readParentId(raw: unknown): string | null | undefined {
  if (raw === null || raw === undefined || raw === "") return null;
  return isUuid(raw) ? raw.toLowerCase() : undefined;
}

/** No 0/O or 1/I/L, so a code read aloud or off paper is not mistaken. Same alphabet as family codes. */
export const PARTNER_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const PARTNER_CODE_LENGTH = 8;

/** Uniform over the alphabet: bytes past the last whole multiple are thrown away, not folded in. */
export function newPartnerCode(): string {
  const n = PARTNER_CODE_ALPHABET.length;
  const limit = 256 - (256 % n);
  let out = "";
  while (out.length < PARTNER_CODE_LENGTH) {
    for (const byte of randomBytes(PARTNER_CODE_LENGTH * 2)) {
      if (byte < limit) out += PARTNER_CODE_ALPHABET[byte % n];
      if (out.length === PARTNER_CODE_LENGTH) break;
    }
  }
  return out;
}

/** Where the next page of children starts: the last row's lower-case name (as Postgres lowered it) and id. */
export function partnerCursor(row: { sortName: string; id: string }): string {
  return `${row.sortName}|${row.id}`;
}

export function parsePartnerCursor(raw: unknown): { name: string; id: string } | null {
  if (typeof raw !== "string") return null;
  const cut = raw.lastIndexOf("|");
  if (cut < 1) return null;
  const name = raw.slice(0, cut);
  const id = raw.slice(cut + 1);
  // Lowering can lengthen a few letters, so the key may run a little past NAME_MAX.
  return name.length <= NAME_MAX * 3 && isUuid(id) ? { name, id } : null;
}
