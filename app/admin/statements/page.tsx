import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ADMIN_COOKIE } from "@/lib/admin-auth";
import { campaignAdminSignedIn } from "@/lib/campaign-admin";
import { AdminGate, AdminShell } from "@/components/admin/AdminShell";
import { creditStatement } from "@/lib/statement-store";
import { FIRST_MONTH, STATEMENT_NOTE, displayName, kindLabel, laMonthOf, parseMonth, shiftMonth, usd } from "@/lib/statements";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Statements | Puen Publishing", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * Ray's monthly statement: what each church body and each sharer earned in a
 * Los Angeles calendar month, highest first, with a CSV of the same.
 */
export default async function StatementsPage({ searchParams }: { searchParams: { month?: string } }) {
  if (!await campaignAdminSignedIn(cookies().get(ADMIN_COOKIE)?.value)) {
    return (
      <AdminGate>
        <h1 className="font-display text-2xl font-bold text-ink">Statements</h1>
        <p className="mt-2 text-ink-soft">Please sign in to the admin page first.</p>
        <a href="/admin" className="btn-primary mt-6 inline-flex w-full justify-center">Sign in</a>
      </AdminGate>
    );
  }

  const { month, from, to } = parseMonth(searchParams.month);
  const rows = await creditStatement(from, to);
  const current = laMonthOf(new Date());
  const title = new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const totalCents = rows?.reduce((sum, r) => sum + r.owedCents, 0) ?? 0;
  const inProgress = month === current;

  return (
    <AdminShell current="statements">
      <h1 className="font-display text-3xl font-bold text-ink">Statement for {title}{inProgress ? " (so far)" : ""}</h1>
      <nav aria-label="Months" className="mt-3 flex flex-wrap gap-3 text-sm">
        {month > FIRST_MONTH && <a href={`/admin/statements?month=${shiftMonth(month, -1)}`} className="btn-secondary">Previous month</a>}
        {month < current && <a href={`/admin/statements?month=${shiftMonth(month, 1)}`} className="btn-secondary">Next month</a>}
        <a href={`/api/admin/statements?month=${month}`} className="btn-primary">Download CSV</a>
      </nav>
      <p className="mt-4 rounded-xl bg-ink/5 p-4 text-sm text-ink-soft">
        What each church body and sharer earned from paid book orders in this month, at the rates in force when each order was credited.{" "}
        {inProgress ? "This month is still running: pay from a finished month. " : ""}{STATEMENT_NOTE}
      </p>

      {rows === null ? (
        <p role="alert" className="mt-6 rounded-xl border border-clay/30 bg-clay/10 p-5 font-semibold text-clay-dark">
          The statement cannot be read right now. Please reload the page in a minute.
        </p>
      ) : rows.length === 0 ? (
        <p className="mt-6 rounded-xl bg-ink/5 p-5 text-ink-soft">No sale was credited to anyone this month.</p>
      ) : (
        <>
          <p className="mt-6 text-lg font-bold text-ink">
            Total owed{inProgress ? " so far" : ""}: ${usd(totalCents)} to {rows.length} {rows.length === 1 ? "earner" : "earners"}
          </p>
          <ul className="mt-4 space-y-3">
            {rows.map((r) => (
              <li key={`${r.kind}-${r.partnerId ?? r.sharerId ?? "removed"}`} className="rounded-2xl border border-ink/10 bg-paper-deep p-4 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-bold text-ink break-words">
                    {displayName(r)}{r.name ? <span className="font-normal text-ink-soft"> ({kindLabel(r.kind)})</span> : null}
                  </p>
                  <p className="text-base font-bold text-ink">${usd(r.owedCents)}</p>
                </div>
                {r.email && <p className="text-ink-soft break-words">{r.email}</p>}
                <p className="mt-1 text-ink-soft">
                  {r.orders} {r.orders === 1 ? "order" : "orders"}, {r.books} {r.books === 1 ? "book" : "books"}
                  {r.unpricedBooks > 0 ? `, ${r.unpricedBooks} with no amount yet` : ""}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </AdminShell>
  );
}
