import { supabase } from "@/lib/supabase";
import type { StatementRow } from "@/lib/statements";

/** Rows per request: below PostgREST's own cap, so a page is never cut short without notice. */
export const STATEMENT_PAGE = 500;
/** More earners than this in one month is far beyond today; stop rather than loop. */
const MAX_ROWS = 100_000;

type Db = {
  kind: string; partner_id: string | null; sharer_id: string | null; name: string | null; email: string | null;
  orders: number | string; books: number | string; owed_cents: number | string; unpriced_books: number | string;
};

/** Postgres bigint may arrive as text; anything that is not a whole number makes the statement unreadable. */
function count(value: number | string): number | null {
  const n = Number(value);
  return value !== null && Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/**
 * What each earner earned between two moments (credit_statement, migration
 * 20261222), every row, read a page at a time. Null when it cannot be read in
 * full: Ray pays from this, so a partial statement is never returned.
 */
export async function creditStatement(from: string, to: string): Promise<StatementRow[] | null> {
  if (!supabase) return null;
  const rows: StatementRow[] = [];
  for (let start = 0; start < MAX_ROWS; start += STATEMENT_PAGE) {
    const { data, error } = await supabase
      .rpc("credit_statement", { p_from: from, p_to: to })
      .range(start, start + STATEMENT_PAGE - 1);
    if (error) {
      console.error("[statements] read failed", error.code, error.message);
      return null;
    }
    const page = (data ?? []) as Db[];
    for (const r of page) {
      const [orders, books, owedCents, unpricedBooks] = [count(r.orders), count(r.books), count(r.owed_cents), count(r.unpriced_books)];
      if (orders === null || books === null || owedCents === null || unpricedBooks === null) {
        console.error("[statements] unreadable totals in a row");
        return null;
      }
      rows.push({ kind: r.kind, partnerId: r.partner_id, sharerId: r.sharer_id, name: r.name, email: r.email, orders, books, owedCents, unpricedBooks });
    }
    if (page.length < STATEMENT_PAGE) return rows;
  }
  console.error("[statements] more rows than expected; statement refused");
  return null;
}
