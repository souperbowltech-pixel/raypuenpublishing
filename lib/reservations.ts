import { normalizeEmail } from "@/lib/family";
import { findPrintedBook, type PrintedBookKey } from "@/lib/checkout";

/**
 * A parent's reservation of a printed book, made while card payments are in
 * test mode and the buy box cannot take real money.
 *
 * Pure on purpose: the API route, the store and the tests share one definition
 * of "valid". The table enforces the same limits; a test keeps them in step.
 */

export interface ReservationInput {
  name: string;
  email: string;
  book: PrintedBookKey;
  copies: number;
}

export type ReservationField = keyof ReservationInput;

export type ReservationResult =
  | { ok: true; value: ReservationInput }
  | { ok: false; field: ReservationField; error: string };

export const RESERVATION_NAME_MAX = 100;
/** A family's order, not a school's: schools use the request form on /neighborhood. */
export const RESERVATION_MAX_COPIES = 10;

/** Characters a real address never needs that would turn a mailto link or Reply-To into something else. */
const EMAIL_URL_CHARS = /[?&#%/:]/;

/** Controls, zero-width marks and bidi overrides: they never belong in what Ray reads. */
const INVISIBLE_CHARS = "\\u0000-\\u001F\\u007F-\\u009F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2069\\uFEFF";
const INVISIBLE = new RegExp(`[${INVISIBLE_CHARS}]`, "g");
const HAS_INVISIBLE = new RegExp(`[${INVISIBLE_CHARS}]`);

/** A web address in a name: never a real name, and a phishing link in Ray's inbox. */
const LINK_LIKE = /https?:|www\.|:\/\/|\.(com|net|org|ru|xyz|top|info|io|ly)\b/i;

/** Half of a surrogate pair on its own: Postgres refuses it, so it must never reach the insert. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export function validateReservation(body: Record<string, unknown>): ReservationResult {
  const rawName = body.name;
  if (typeof rawName !== "string" || LONE_SURROGATE.test(rawName)) {
    return { ok: false, field: "name", error: "Please enter your name." };
  }
  const name = rawName.replace(INVISIBLE, " ").replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, field: "name", error: "Please enter your name." };
  // Ray's email shows the name, and his mail app would turn a web address into a link.
  if (LINK_LIKE.test(name)) return { ok: false, field: "name", error: "Please enter just your name." };
  // Code points, as Postgres char_length counts them, so an emoji counts once.
  if ([...name].length > RESERVATION_NAME_MAX) {
    return { ok: false, field: "name", error: `Please keep your name to ${RESERVATION_NAME_MAX} characters or fewer.` };
  }

  const badEmail = { ok: false as const, field: "email" as const, error: "Please enter a valid email address." };
  const rawEmail = body.email;
  if (typeof rawEmail !== "string" || LONE_SURROGATE.test(rawEmail) || HAS_INVISIBLE.test(rawEmail)) return badEmail;
  if (EMAIL_URL_CHARS.test(rawEmail)) return badEmail;
  const email = normalizeEmail(rawEmail);
  if (!email.ok) return badEmail;

  const book = findPrintedBook(body.book);
  if (!book) return { ok: false, field: "book", error: "Please choose a book." };

  // Only a number or digits count: Number(true) is 1, and that is not a reservation for one copy.
  const raw = typeof body.copies === "string" ? body.copies.trim() : body.copies;
  const copies = typeof raw === "number" ? raw : typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(copies) || copies < 1 || copies > RESERVATION_MAX_COPIES) {
    return { ok: false, field: "copies", error: `Please choose between 1 and ${RESERVATION_MAX_COPIES} copies.` };
  }

  return { ok: true, value: { name, email: email.value, book: book.key, copies } };
}

/** The hidden "website" field. People never see it, so only a form-filling bot fills it. */
export function isLikelyBot(body: Record<string, unknown>): boolean {
  const value = body.website;
  if (value === undefined || value === null || value === false) return false;
  if (typeof value === "string") return value.trim() !== "";
  return true;
}
