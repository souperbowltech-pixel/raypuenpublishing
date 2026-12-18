"use client";

import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Spinner } from "@/components/ui/Spinner";
import type { CreditRow } from "@/lib/credit-store";
import { CREDIT_ROLES, type CreditKind, type CreditRole, type Rates } from "@/lib/sale-credits";

const ROLE_LABEL: Record<CreditRole, string> = {
  church: "Church or school",
  conference: "Conference",
  union: "Union",
  top: "Top share (Division in its countries, otherwise the GC)",
  sharer: "Sharer (paid from the third sale)",
};

/** How a credited sale reads in the list. */
const CREDIT_LABEL: Record<CreditKind, string> = {
  church: "Church or school", conference: "Conference", union: "Union", top: "Top share", sharer: "Sharer",
  stand_in: "Sharer, standing in for a Conference",
};

const money = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));

/**
 * Ray's shares: what each one earns per book, and the newest credits. A rate
 * left empty records sales without an amount until he sets it.
 */
export function SharesPanel({ rates, credits }: { rates: Rates | null; credits: CreditRow[] | null }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<CreditRole, string>>(
    Object.fromEntries(CREDIT_ROLES.map((r) => [r, money(rates?.[r] ?? null)])) as Record<CreditRole, string>
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const sending = useRef(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/partners", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rates", rates: values }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: unknown };
      if (res.ok) {
        setMessage({ ok: true, text: "Saved. New sales use these rates; past sales keep theirs." });
        router.refresh();
      } else {
        setMessage({ ok: false, text: typeof data.error === "string" ? data.error : "That could not be saved. Please try again." });
      }
    } catch {
      setMessage({ ok: false, text: "Could not reach the site. Please check the connection and try again." });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="shares" className="mt-12">
      <h2 id="shares" className="font-display text-2xl font-bold text-ink">Shares per book</h2>
      {rates === null ? (
        <p role="alert" className="mt-4 rounded-xl border border-clay/30 bg-clay/10 p-5 font-semibold text-clay-dark">
          The rates cannot be read right now. Please reload the page in a minute.
        </p>
      ) : (
        <form onSubmit={save} noValidate className="mt-4 grid gap-3 sm:grid-cols-2">
          {CREDIT_ROLES.map((role) => (
            <div key={role}>
              <label htmlFor={`rate-${role}`} className="mb-1 block text-xs font-bold uppercase tracking-wider text-ink-soft">{ROLE_LABEL[role]}</label>
              <div className="flex items-center gap-2">
                <span aria-hidden="true">$</span>
                <input id={`rate-${role}`} inputMode="decimal" autoComplete="off" placeholder="not set" value={values[role]}
                  onChange={(e) => setValues((v) => ({ ...v, [role]: e.target.value }))} className="input min-h-11 w-32 text-sm" />
              </div>
            </div>
          ))}
          <div className="sm:col-span-2">
            <button type="submit" disabled={busy} className="btn-primary inline-flex min-h-11">
              {busy ? <><Spinner /> Saving</> : "Save rates"}
            </button>
            {message && (
              <p role={message.ok ? "status" : "alert"} className={`mt-2 text-sm font-semibold ${message.ok ? "text-ink" : "text-clay-dark"}`}>{message.text}</p>
            )}
          </div>
        </form>
      )}

      <h3 className="mt-8 font-display text-xl font-bold text-ink">Newest credited sales</h3>
      {credits === null ? (
        <p role="alert" className="mt-3 rounded-xl border border-clay/30 bg-clay/10 p-4 text-sm font-semibold text-clay-dark">
          The credited sales cannot be read right now.
        </p>
      ) : credits.length === 0 ? (
        <p className="mt-3 rounded-xl bg-ink/5 p-4 text-sm text-ink-soft">No sale has been credited yet.</p>
      ) : (
        <ul className="mt-3 space-y-2 text-sm">
          {credits.map((c) => (
            <li key={c.id} className="rounded-xl bg-paper-deep p-3">
              <span className="font-bold text-ink">{c.who ?? "Removed"}</span>
              {`, ${CREDIT_LABEL[c.role]}, ${c.copies} ${c.copies === 1 ? "book" : "books"}`}
              {c.saleNumber !== null ? `, sale ${c.saleNumber}` : ""}
              {`, ${c.amountCents === null ? "no amount" : `$${money(c.amountCents)}`}, ${c.createdAt.slice(0, 10)}`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
