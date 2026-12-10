import { supabase, usingServiceRole } from "@/lib/supabase";
import { UUID_PATTERN } from "@/lib/campaign";
import { findPrintedBook, type PrintedBookKey } from "@/lib/checkout";

/**
 * The "ordering is open" outbox (migration 20261210). Every function answers
 * null or false on any failure, never throws: the admin page says "could not",
 * and nothing is lost, because unsent rows stay in the table.
 */

function db() {
  return supabase && usingServiceRole ? supabase : null;
}

export interface OrderingNotice {
  id: string;
  lease: string;
  attempts: number;
  email: string;
  firstName: string;
  /** Book key to copies, only books the shop still sells. */
  books: Partial<Record<PrintedBookKey, number>>;
}

export interface OrderingSummary {
  waiting: number;
  sent: number;
  failed: number;
  /** A send started and never reported back: checked by hand, never resent by itself. */
  unknown: number;
}

export interface OrderingProblem {
  email: string;
  reason: string | null;
  attempts: number;
}

/** A claimed row that cannot be written as an email. It is finished as failed, not sent. */
export interface BadClaim {
  id: string;
  lease: string;
}

const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const uuid = (value: unknown) => typeof value === "string" && UUID_PATTERN.test(value);

/** A claimed row as the database returns it, or null when it cannot become an email. */
export function toNotice(raw: unknown): OrderingNotice | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (!uuid(r.id) || !uuid(r.lease)) return null;
  if (typeof r.email !== "string" || typeof r.firstName !== "string" || !r.firstName.trim() || !count(r.attempts)) return null;
  if (r.books === null || typeof r.books !== "object" || Array.isArray(r.books)) return null;
  const books: OrderingNotice["books"] = {};
  // A book the shop no longer sells is left out; the others are still named.
  for (const [key, copies] of Object.entries(r.books as Record<string, unknown>)) {
    if (!findPrintedBook(key)) continue;
    if (typeof copies !== "number" || !Number.isInteger(copies) || copies < 1 || copies > 10) return null;
    books[key as PrintedBookKey] = copies;
  }
  if (Object.keys(books).length === 0) return null;
  return { id: r.id as string, lease: r.lease as string, attempts: r.attempts as number, email: r.email, firstName: r.firstName, books };
}

/** Fill the outbox from both reservation lists; the number still waiting to be sent. */
export async function prepareOrderingNotices(): Promise<number | null> {
  const client = db();
  if (!client) return null;
  try {
    const { data, error } = await client.rpc("prepare_ordering_notices");
    if (error || !count(data)) {
      console.error("[ordering-notices] prepare failed", error?.code);
      return null;
    }
    return data as number;
  } catch {
    console.error("[ordering-notices] prepare threw");
    return null;
  }
}

/**
 * Up to `limit` rows (the database caps it at 5), each leased for two minutes.
 * Each row is checked on its own: a malformed one comes back in `bad`, so it
 * can be finished as failed without holding up the others.
 */
export async function claimOrderingNotices(limit = 5): Promise<{ good: OrderingNotice[]; bad: BadClaim[] } | null> {
  const client = db();
  if (!client) return null;
  try {
    const { data, error } = await client.rpc("claim_ordering_notices", { p_limit: limit });
    if (error || !Array.isArray(data)) return null;
    const good: OrderingNotice[] = [];
    const bad: BadClaim[] = [];
    for (const raw of data) {
      const notice = toNotice(raw);
      if (notice) {
        good.push(notice);
        continue;
      }
      console.error("[ordering-notices] a claimed row did not match the expected shape");
      const r = (raw ?? {}) as Record<string, unknown>;
      if (uuid(r.id) && uuid(r.lease)) bad.push({ id: r.id as string, lease: r.lease as string });
    }
    return { good, bad };
  } catch {
    console.error("[ordering-notices] claim threw");
    return null;
  }
}

export async function finishOrderingNotice(notice: { id: string; lease: string }, sent: boolean, failure: string | null): Promise<boolean> {
  const client = db();
  if (!client) return false;
  try {
    const { data, error } = await client.rpc("finish_ordering_notice", {
      p_id: notice.id,
      p_lease: notice.lease,
      p_sent: sent,
      p_failure: failure,
    });
    return !error && data === true;
  } catch {
    console.error("[ordering-notices] finish threw");
    return false;
  }
}

export async function orderingNoticeSummary(): Promise<OrderingSummary | null> {
  const client = db();
  if (!client) return null;
  try {
    const { data, error } = await client.rpc("ordering_notice_summary");
    if (error || data === null || typeof data !== "object") return null;
    const s = data as Record<string, unknown>;
    if (![s.waiting, s.sent, s.failed, s.unknown].every(count)) return null;
    return { waiting: s.waiting as number, sent: s.sent as number, failed: s.failed as number, unknown: s.unknown as number };
  } catch {
    console.error("[ordering-notices] summary threw");
    return null;
  }
}

/** The addresses that need Ray by hand: gave up, or outcome unknown. */
export async function orderingNoticeProblems(): Promise<OrderingProblem[] | null> {
  const client = db();
  if (!client) return null;
  try {
    const { data, error } = await client.rpc("ordering_notice_problems");
    if (error || !Array.isArray(data)) return null;
    const rows: OrderingProblem[] = [];
    for (const raw of data) {
      const r = (raw ?? {}) as Record<string, unknown>;
      if (typeof r.email !== "string" || !count(r.attempts) || (r.reason !== null && typeof r.reason !== "string")) return null;
      rows.push({ email: r.email, reason: r.reason as string | null, attempts: r.attempts as number });
    }
    return rows;
  } catch {
    console.error("[ordering-notices] problem list threw");
    return null;
  }
}
