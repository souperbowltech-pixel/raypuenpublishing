import { supabase } from "@/lib/supabase";
import { sendEmail, emailConfigured, redactEmail, type EmailResult } from "@/lib/email";
import { approvalRecipient } from "@/lib/notifications";
import { PRINTED_BOOKS, type PrintedBookKey } from "@/lib/checkout";
import { csvCell } from "@/lib/campaign";
import { parsePageCursor } from "@/lib/page-cursor";
import type { ReservationInput } from "@/lib/reservations";

/**
 * Where a reservation is kept, and how Ray hears about it.
 *
 * The row in public.reservations is the reservation. The email to Ray is a
 * courtesy on top: a failed send never loses it, because /admin lists every row.
 */

export interface ReservationRow extends ReservationInput {
  id: string;
  createdAt: string;
  updatedAt: string;
}

/** `created` is false when this email had already reserved this book: nothing changed. */
export type SaveResult = { ok: true; created: boolean } | { ok: false; reason: "unavailable" | "error" };

/**
 * One row per parent and book. The first reservation wins: the same email
 * reserving the same book again changes nothing, so a double click never counts
 * twice and nobody who knows a parent's address can rewrite their reservation.
 */
export async function saveReservation(input: ReservationInput): Promise<SaveResult> {
  if (!supabase) {
    console.error("[reservations] no database configured; reservation not saved");
    return { ok: false, reason: "unavailable" };
  }

  const { data, error } = await supabase
    .from("reservations")
    .upsert(
      { name: input.name, email: input.email, book: input.book, copies: input.copies },
      { onConflict: "email,book", ignoreDuplicates: true }
    )
    .select("id");

  if (error || !Array.isArray(data)) {
    console.error("[reservations] insert failed", error?.code, error?.message);
    return { ok: false, reason: "error" };
  }
  // A duplicate is skipped by the database and returns no row.
  return { ok: true, created: data.length > 0 };
}

const COLUMNS = "id, name, email, book, copies, created_at, updated_at";

type DbRow = {
  id: string;
  name: string;
  email: string;
  book: PrintedBookKey;
  copies: number;
  created_at: string;
  updated_at: string;
};

function toRow(row: DbRow): ReservationRow {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    book: row.book,
    copies: row.copies,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** One admin page. Ray reads these by eye, so 50 is plenty; the CSV has them all. */
export const RESERVATIONS_PAGE_SIZE = 50;

/**
 * Newest first, one page at a time. Returns null when the list cannot be read,
 * so the page can say so instead of showing an empty list.
 */
export async function listReservations(cursor?: string): Promise<ReservationRow[] | null> {
  if (!supabase) return null;

  let query = supabase
    .from("reservations")
    .select(COLUMNS)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(RESERVATIONS_PAGE_SIZE);

  const after = parsePageCursor(cursor);
  if (after) {
    // Both values passed strict patterns, so they cannot break out of the filter.
    query = query.or(
      `created_at.lt."${after.createdAt}",and(created_at.eq."${after.createdAt}",id.lt.${after.id})`
    );
  }

  const { data, error } = await query;
  if (error) {
    console.error("[reservations] list failed", error.code, error.message);
    return null;
  }
  return ((data || []) as DbRow[]).map(toRow);
}

/** Rows per database read for the CSV: PostgREST answers at most 1,000 at a time. */
const CSV_BATCH = 1000;
/** A ceiling so one download can never run away; far above any family campaign. */
export const CSV_MAX_ROWS = 50_000;

/**
 * Every reservation, oldest first, read in batches. Null when the table cannot
 * be read, or when it holds more than CSV_MAX_ROWS: a cut-off list is never
 * offered as the complete one.
 */
export async function listAllReservations(): Promise<ReservationRow[] | null> {
  if (!supabase) return null;
  const rows: ReservationRow[] = [];
  for (let from = 0; from < CSV_MAX_ROWS; from += CSV_BATCH) {
    const { data, error } = await supabase
      .from("reservations")
      .select(COLUMNS)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + CSV_BATCH - 1);
    if (error) {
      console.error("[reservations] csv read failed", error.code, error.message);
      return null;
    }
    const batch = (data || []) as DbRow[];
    rows.push(...batch.map(toRow));
    if (batch.length < CSV_BATCH) return rows;
  }
  console.error("[reservations] csv refused: more than", CSV_MAX_ROWS, "rows");
  return null;
}

export function bookName(key: PrintedBookKey): string {
  return PRINTED_BOOKS[key].title;
}

/** Opens in Excel with names in any language intact (the BOM), and formulas defused by csvCell. */
export function reservationsCsv(rows: ReservationRow[]): string {
  const header = ["Name", "Email", "Book", "Copies", "Reserved (UTC)", "Last changed (UTC)"];
  const lines = rows.map((r) => [r.name, r.email, bookName(r.book), r.copies, r.createdAt, r.updatedAt]);
  return "﻿" + [header, ...lines].map((cells) => cells.map(csvCell).join(",")).join("\r\n");
}

/** Plain text, because the person reading it is Ray, on whatever mail app he uses. */
export function reservationEmailText(input: ReservationInput): string {
  return [
    "A parent reserved a book on puenpublishing.com.",
    "",
    `Name: ${input.name}`,
    `Email: ${input.email}`,
    `Book: ${bookName(input.book)}`,
    `Copies: ${input.copies}`,
    "",
    "This is a reservation, not a paid order. Every reservation is listed on the admin page.",
  ].join("\n");
}

/** Tell Ray. The caller only logs the result, because the saved row is what matters. */
export async function notifyReservation(input: ReservationInput): Promise<EmailResult> {
  if (!emailConfigured()) return { sent: false, reason: "not-configured" };
  const result = await sendEmail({
    to: approvalRecipient(),
    subject: `Book reserved: ${input.copies} ${input.copies === 1 ? "copy" : "copies"}`,
    text: reservationEmailText(input),
    replyTo: input.email,
    fromName: "Puen Publishing",
  });
  if (!result.sent) {
    console.warn("[reservations] notification not sent", result.reason, redactEmail(input.email));
  }
  return result;
}
