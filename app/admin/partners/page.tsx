import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ADMIN_COOKIE } from "@/lib/admin-auth";
import { campaignAdminSignedIn } from "@/lib/campaign-admin";
import { listPartners, partnerLine, searchPartners } from "@/lib/partner-store";
import { isUuid, LEVEL_LABEL, parsePartnerCursor } from "@/lib/partners";
import { PartnerManager } from "@/components/admin/PartnerManager";
import { SharerList } from "@/components/admin/SharerList";
import { SharesPanel } from "@/components/admin/SharesPanel";
import { getRates, recentCredits } from "@/lib/credit-store";
import { listSharers } from "@/lib/sharer-store";
import { parsePageCursor } from "@/lib/page-cursor";
import { AdminGate, AdminShell } from "@/components/admin/AdminShell";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Church Network | Puen Publishing", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * The church network, one level at a time: the top (General Conference and
 * churches with nothing above them), then whatever Ray opens. A search box
 * jumps straight to any body by part of its name.
 */
export default async function PartnersAdminPage({ searchParams }: { searchParams: { in?: string; after?: string; q?: string; sharers?: string } }) {
  if (!await campaignAdminSignedIn(cookies().get(ADMIN_COOKIE)?.value)) {
    return (
      <AdminGate>
        <h1 className="font-display text-2xl font-bold text-ink">Church network</h1>
        <p className="mt-2 text-ink-soft">Please sign in to the admin page first.</p>
        <a href="/admin" className="btn-primary mt-6 inline-flex w-full justify-center">Sign in</a>
      </AdminGate>
    );
  }

  const inId = isUuid(searchParams.in) ? searchParams.in.toLowerCase() : null;
  const after = parsePartnerCursor(searchParams.after) ? searchParams.after : undefined;
  const query = typeof searchParams.q === "string" ? searchParams.q.trim().slice(0, 120) : "";

  const line = inId ? await partnerLine(inId) : [];
  const parent = line && line.length > 0 ? line[line.length - 1] : null;
  const missing = inId !== null && line !== null && line.length === 0;
  // Sharers are listed at the top of the network only.
  const sharersAfter = parsePageCursor(searchParams.sharers) ? searchParams.sharers : undefined;
  const [page, hits, sharers, rates, credits] = await Promise.all([
    line === null ? Promise.resolve(null) : listPartners(parent?.id ?? null, after),
    query ? searchPartners(query) : Promise.resolve(null),
    inId ? Promise.resolve(undefined) : listSharers(sharersAfter),
    // Rates and credits are shown at the top of the network only.
    inId ? Promise.resolve(undefined) : getRates(),
    inId ? Promise.resolve(undefined) : recentCredits(),
  ]);

  const here = parent ? `/admin/partners?in=${parent.id}` : "/admin/partners";
  const join = here.includes("?") ? "&" : "?";
  const olderHref = page?.next ? `${here}${join}after=${encodeURIComponent(page.next)}` : null;

  return (
    <AdminShell current="partners">
      <h1 className="font-display text-3xl font-bold text-ink">Church network</h1>
      <p className="mt-2 text-ink-soft">
        Every church body, each under the one above it: General Conference, Division, Union, Conference, church or school.
      </p>

      <form method="GET" action="/admin/partners" role="search" className="mt-6 flex flex-wrap gap-2">
        <label htmlFor="partner-search" className="sr-only">Find by name</label>
        <input id="partner-search" name="q" type="search" defaultValue={query} placeholder="Find by part of a name"
          autoComplete="off" className="input min-h-11 flex-1 text-sm" />
        <button type="submit" className="btn-secondary">Find</button>
      </form>

      {query && (
        hits === null ? (
          <p role="alert" className="mt-4 rounded-xl border border-clay/30 bg-clay/10 p-4 text-sm font-semibold text-clay-dark">
            The search did not work just now. Please try again in a minute.
          </p>
        ) : hits.length === 0 ? (
          <p className="mt-4 rounded-xl bg-ink/5 p-4 text-sm text-ink-soft">Nothing matches &ldquo;{query}&rdquo;.</p>
        ) : (
          <ul aria-label="Search results" className="mt-4 space-y-1 rounded-xl bg-ink/5 p-4 text-sm">
            {hits.map((hit) => (
              <li key={hit.id}>
                <a href={`/admin/partners?in=${hit.id}`} className="inline-flex min-h-11 items-center underline">
                  {hit.name} ({LEVEL_LABEL[hit.level]})
                </a>
              </li>
            ))}
          </ul>
        )
      )}

      {missing && (
        <p role="alert" className="mt-6 rounded-xl border border-clay/30 bg-clay/10 p-4 text-sm font-semibold text-clay-dark">
          That record no longer exists. Showing the top of the network.
        </p>
      )}

      {line && line.length > 0 && (
        <nav aria-label="Where you are" className="mt-6 text-sm">
          <ol className="flex flex-wrap items-center gap-x-2">
            <li><a href="/admin/partners" className="inline-flex min-h-11 items-center underline">Top</a></li>
            {line.map((p, i) => (
              <li key={p.id} className="flex items-center gap-x-2">
                <span aria-hidden="true">/</span>
                {i === line.length - 1
                  ? <span aria-current="page" className="font-bold text-ink">{p.name}</span>
                  : <a href={`/admin/partners?in=${p.id}`} className="inline-flex min-h-11 items-center underline">{p.name}</a>}
              </li>
            ))}
          </ol>
        </nav>
      )}

      {line === null ? (
        // Where Ray is cannot be known, so neither a heading nor an add form is offered.
        <p role="alert" className="mt-8 rounded-xl border border-clay/30 bg-clay/10 p-5 font-semibold text-clay-dark">
          The church network list cannot be read right now. Please reload the page in a minute.
        </p>
      ) : (
        <PartnerManager parent={parent} rows={page?.rows ?? null} olderHref={olderHref} newestHref={after ? here : null} />
      )}

      {rates !== undefined && credits !== undefined && <SharesPanel rates={rates} credits={credits} />}

      {sharers !== undefined && (
        <SharerList
          rows={sharers?.rows ?? null}
          olderHref={sharers?.next ? `/admin/partners?sharers=${encodeURIComponent(sharers.next)}` : null}
          newestHref={sharersAfter ? "/admin/partners" : null}
        />
      )}
    </AdminShell>
  );
}
