import type { SharerRow } from "@/lib/sharer-store";
import { sharerUrl } from "@/lib/sharers";

/**
 * Everyone who registered at /share, newest first, on Ray's Church network
 * page: who they are, their link, the church they came through, and how many
 * families they have sent so far.
 */
export function SharerList({ rows, olderHref, newestHref }: { rows: SharerRow[] | null; olderHref: string | null; newestHref: string | null }) {
  return (
    <section aria-labelledby="sharer-list" className="mt-12">
      <h2 id="sharer-list" className="font-display text-2xl font-bold text-ink">Sharers</h2>
      <p className="mt-1 text-sm text-ink-soft">People who registered at /share for their own link. Each got it by email.</p>

      {rows === null ? (
        <p role="alert" className="mt-4 rounded-xl border border-clay/30 bg-clay/10 p-5 font-semibold text-clay-dark">
          The list of sharers cannot be read right now. Please reload the page in a minute.
        </p>
      ) : rows.length === 0 ? (
        <p className="mt-4 rounded-xl bg-ink/5 p-5 text-ink-soft">{newestHref ? "There are no more." : "No one has registered yet."}</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {rows.map((row) => (
            <li key={row.id} className="rounded-2xl border border-ink/10 bg-paper-deep p-4 text-sm">
              <p className="font-bold text-ink break-words">{row.name}</p>
              <p className="text-ink-soft break-words">{row.email}</p>
              <p className="mt-1 break-all font-mono text-ink">{sharerUrl(row.code)}</p>
              <p className="mt-1 text-ink-soft">
                {row.churchName ? `Came through ${row.churchName}. ` : ""}
                {row.families === 1 ? "1 family sent" : `${row.families} families sent`}
                {row.churches > 0 ? `, ${row.churches === 1 ? "1 church" : `${row.churches} churches`} brought in` : ""}
                {`, registered ${row.createdAt.slice(0, 10)}`}
              </p>
            </li>
          ))}
        </ul>
      )}

      {(olderHref || newestHref) && (
        <nav aria-label="More sharers" className="mt-4 flex flex-wrap gap-3 text-sm">
          {newestHref && <a href={newestHref} className="btn-secondary">Newest</a>}
          {olderHref && <a href={olderHref} className="btn-secondary">Older</a>}
        </nav>
      )}
    </section>
  );
}
