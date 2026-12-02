import { RESERVATIONS_PAGE_SIZE, bookName, type ReservationRow } from "@/lib/reservation-store";
import { pageCursor } from "@/lib/page-cursor";
import { pacificTime } from "@/lib/campaign-admin";

/**
 * Book reservations from the "Reserve your copy" form, newest first, on /admin.
 *
 * The email to Ray is a courtesy; this list (and its CSV) is where every saved
 * reservation can be read, so `rows === null` says so plainly instead of
 * looking like an empty list.
 */
export function ReservationsList({ rows, paged }: { rows: ReservationRow[] | null; paged: boolean }) {
  const more = rows !== null && rows.length === RESERVATIONS_PAGE_SIZE;
  return (
    <section aria-labelledby="reservations" className="mt-12">
      <h2 id="reservations" className="font-display text-2xl font-bold text-ink">
        Book reservations
      </h2>
      <p className="mt-1 text-sm text-ink-soft">
        Parents who reserved a book while payments are not yet open. Newest first. Not paid orders.
      </p>
      <a href="/api/admin/reservations" className="btn-secondary mt-4 inline-flex min-h-11 items-center">
        Download all as CSV
      </a>

      {rows === null ? (
        <p role="alert" className="mt-6 rounded-xl border border-clay/30 bg-clay/10 p-5 font-semibold text-clay-dark">
          The reservations could not be loaded just now. Please reload the page in a minute. Nothing has been lost.
        </p>
      ) : rows.length === 0 ? (
        <p className="mt-6 rounded-xl bg-ink/5 p-5 text-ink-soft">
          {paged ? "There are no older reservations." : "No reservations yet. Each one appears here the moment a parent sends it."}
        </p>
      ) : (
        <ul className="mt-6 space-y-3">
          {rows.map((row) => (
            <li key={row.id} className="rounded-2xl border border-ink/10 bg-paper-deep p-5">
              <p className="font-display text-lg font-bold text-ink">{row.name}</p>
              <p className="text-sm text-ink-soft">
                {/* Encoded, so an address carrying "?cc=" cannot add recipients to Ray's reply. */}
                <a href={`mailto:${encodeURIComponent(row.email).replace(/%40/g, "@")}`} className="inline-flex min-h-11 items-center break-all underline">
                  {row.email}
                </a>
              </p>
              <p className="text-sm text-ink">
                {row.copies} {row.copies === 1 ? "copy" : "copies"} of {bookName(row.book)}
              </p>
              <p className="text-sm text-ink-soft">Reserved {pacificTime(row.createdAt)}</p>
            </li>
          ))}
        </ul>
      )}

      {(paged || more) && (
        <nav aria-label="More reservations" className="mt-6 flex flex-wrap gap-4 text-sm font-semibold">
          {paged && (
            <a href="/admin#reservations" className="inline-flex min-h-11 items-center underline">
              Back to the newest
            </a>
          )}
          {more && (
            <a
              href={`/admin?rbefore=${encodeURIComponent(pageCursor(rows[rows.length - 1]))}#reservations`}
              className="inline-flex min-h-11 items-center underline"
            >
              Older reservations
            </a>
          )}
        </nav>
      )}
    </section>
  );
}
