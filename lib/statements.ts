import { csvCell } from "@/lib/campaign";
import { LEVEL_LABEL, isPartnerLevel } from "@/lib/partner-levels";

/**
 * Ray's monthly statement: the month he asks for, as LA calendar bounds, and
 * the rows as a CSV. Pure: the database is in lib/statement-store.ts.
 */

/** Ray is in California, so a month is a Los Angeles calendar month. */
const ZONE = "America/Los_Angeles";

export interface StatementRow {
  kind: string;
  partnerId: string | null;
  sharerId: string | null;
  name: string | null;
  email: string | null;
  orders: number;
  books: number;
  owedCents: number;
  unpricedBooks: number;
}

export interface Month {
  /** "2026-12" */
  month: string;
  from: string;
  to: string;
}

/** The UTC moment of midnight on the 1st of a month in Los Angeles. */
function laMonthStart(year: number, month: number): Date {
  // Start from UTC midnight, then move by the zone's offset at that moment.
  const guess = new Date(Date.UTC(year, month - 1, 1));
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, timeZoneName: "longOffset" }).formatToParts(guess);
  const offset = parts.find((p) => p.type === "timeZoneName")?.value ?? "";
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(offset);
  // A month a whole hour out would move sales between statements: fail loudly instead.
  if (!m) throw new Error(`Los Angeles offset unreadable: "${offset}"`);
  const minutes = (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  // Read at UTC midnight (the afternoon before in LA). US clocks change at 02:00
  // on a Sunday in March or November, never across that midnight, so it holds.
  return new Date(guess.getTime() - minutes * 60_000);
}

/** The month in Los Angeles at a moment, as "YYYY-MM". */
export function laMonthOf(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit" }).formatToParts(now);
  return `${parts.find((p) => p.type === "year")!.value}-${parts.find((p) => p.type === "month")!.value}`;
}

/** The first month a statement can be asked for. */
export const FIRST_MONTH = "2026-01";

/** The month asked for, or this month for anything malformed, too early or still to come. */
export function parseMonth(raw: unknown, now = new Date()): Month {
  const current = laMonthOf(now);
  const asked = typeof raw === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) && raw >= FIRST_MONTH && raw <= current ? raw : current;
  const [year, month] = asked.split("-").map(Number);
  const next = month === 12 ? [year + 1, 1] : [year, month + 1];
  return { month: asked, from: laMonthStart(year, month).toISOString(), to: laMonthStart(next[0], next[1]).toISOString() };
}

/** The month before or after, as "YYYY-MM". */
export function shiftMonth(month: string, by: -1 | 1): string {
  const [year, m] = month.split("-").map(Number);
  const total = year * 12 + (m - 1) + by;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

export function kindLabel(kind: string): string {
  if (kind === "sharer") return "Sharer";
  if (kind === "stand_in") return "Sharer, standing in for a Conference";
  if (kind === "removed") return "Removed body";
  return isPartnerLevel(kind) ? LEVEL_LABEL[kind] : kind;
}

export function displayName(row: StatementRow): string {
  return row.name ?? (row.kind === "sharer" || row.kind === "stand_in" ? "Removed sharer" : "Removed body");
}

export function usd(cents: number): string {
  return (cents / 100).toFixed(2);
}

/** Opens in Excel with names in any language intact (the BOM), and formulas defused by csvCell. */
export function statementCsv(rows: StatementRow[], month: string, inProgress = false): string {
  const header = ["Name", "Kind", "Contact email", "Orders", "Books", "Owed (USD)", "Books with no amount yet", "Month"];
  const lines = rows.map((r) => [displayName(r), kindLabel(r.kind), r.email ?? "", r.orders, r.books, usd(r.owedCents), r.unpricedBooks, month]);
  const total = ["Total", "", "", "", "", usd(rows.reduce((sum, r) => sum + r.owedCents, 0)), "", month];
  const notes = [[STATEMENT_NOTE], ...(inProgress ? [["This month is still running: these are the amounts so far."]] : [])];
  return "﻿" + [header, ...lines, total, [], ...notes].map((cells) => cells.map(csvCell).join(",")).join("\r\n");
}

/** Said wherever Ray reads a statement, on the page and in the CSV. */
export const STATEMENT_NOTE =
  "Amounts are before refunds: a refunded order is not yet taken off. A sale counts in the month it was credited, which is when Stripe confirmed it to the site.";
