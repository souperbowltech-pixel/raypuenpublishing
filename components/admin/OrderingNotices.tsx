"use client";

import { useRef, useState } from "react";
import type { OrderingProblem, OrderingSummary } from "@/lib/ordering-notice-store";
import { loopMessage, readyMessage, runSendLoop } from "@/lib/ordering-send-loop";
import { Spinner } from "@/components/ui/Spinner";

/**
 * /admin: the one "ordering is open" email to every parent who reserved.
 *
 * Sending first brings the list up to date (both reservation lists merged, one
 * row per email), then sends in batches for as long as this page stays open,
 * and can be stopped; anything not sent stays waiting. Addresses that gave up,
 * or whose outcome is unknown, are listed for Ray to follow up by hand. Nothing
 * runs while payments are in test mode, because the email says ordering is open.
 */
export function OrderingNotices({
  testMode,
  initial,
  problems: initialProblems,
  preview,
}: {
  testMode: boolean;
  /** Null when the outbox cannot be read, usually because its migration has not been run. */
  initial: OrderingSummary | null;
  problems: OrderingProblem[] | null;
  preview: { subject: string; text: string };
}) {
  const [summary, setSummary] = useState(initial);
  const [problems, setProblems] = useState(initialProblems);
  const [busy, setBusy] = useState<"prepare" | "send" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const stop = useRef(false);

  async function call(action: "prepare" | "send"): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
    try {
      const res = await fetch("/api/admin/ordering-notices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (data.summary && typeof data.summary === "object") setSummary(data.summary as OrderingSummary);
      if (Array.isArray(data.problems)) setProblems(data.problems as OrderingProblem[]);
      if (!res.ok) return { ok: false, error: typeof data.error === "string" ? data.error : "Something went wrong. Nothing more was sent." };
      return { ok: true, data };
    } catch {
      return { ok: false, error: "The connection dropped. Nothing more was sent; reload and try again." };
    }
  }

  async function prepare() {
    setBusy("prepare");
    setMessage(null);
    const result = await call("prepare");
    setMessage(result.ok ? readyMessage(Number(result.data.waiting) || 0) : result.error);
    setBusy(null);
  }

  async function send() {
    setConfirming(false);
    setBusy("send");
    setMessage(null);
    stop.current = false;
    // Reservations made since the list was last prepared are included too.
    const prepared = await call("prepare");
    if (!prepared.ok) {
      setMessage(prepared.error);
      setBusy(null);
      return;
    }
    const outcome = await runSendLoop(async () => {
      const result = await call("send");
      return result.ok ? { ok: true, accepted: Number(result.data.accepted) || 0 } : result;
    }, () => stop.current);
    setMessage(loopMessage(outcome));
    setBusy(null);
  }

  const waiting = summary?.waiting ?? 0;
  const off = testMode || summary === null || busy !== null;
  const counts = [
    ["Waiting", summary?.waiting],
    ["Sent", summary?.sent],
    ["Gave up", summary?.failed],
    ["Unknown", summary?.unknown],
  ] as const;

  return (
    <section aria-labelledby="ordering-notices" className="mt-12">
      <h2 id="ordering-notices" className="font-display text-2xl font-bold text-ink">
        Tell reserved parents that ordering is open
      </h2>
      <p className="mt-1 text-sm text-ink-soft">
        One email to every parent who reserved, from the Reserve form and the Christmas campaign. Each email address gets it once.
      </p>

      {testMode && (
        <p role="status" className="mt-4 rounded-xl bg-ink/5 p-4 text-sm font-semibold text-ink">
          Payments are still in test mode, so this is switched off. It opens by itself once live payments are on.
        </p>
      )}
      {summary === null && (
        <p role="alert" className="mt-4 rounded-xl border border-clay/30 bg-clay/10 p-4 text-sm font-semibold text-clay-dark">
          The email list cannot be read. Its database table may not be set up yet.
        </p>
      )}

      {summary && (
        <dl className="mt-4 grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
          {counts.map(([label, value]) => (
            <div key={label} className="rounded-xl bg-paper-deep p-3">
              <dt className="text-xs font-bold uppercase tracking-wider text-ink-soft">{label}</dt>
              <dd className="font-display text-2xl font-bold text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      {problems && problems.length > 0 && (
        <div className="mt-4 rounded-xl border border-clay/30 bg-clay/10 p-4 text-sm">
          <p className="font-semibold text-clay-dark">
            These need you by hand. &quot;Unknown&quot; means the email may have gone out; check before writing again.
          </p>
          <ul className="mt-2 space-y-1">
            {problems.map((p) => (
              <li key={p.email} className="break-all text-ink">
                {p.email}: {p.reason === "in-flight" ? "unknown" : `gave up (${p.reason ?? "error"})`}
              </li>
            ))}
          </ul>
        </div>
      )}

      <details className="mt-4 rounded-xl border border-ink/10 p-4">
        <summary className="min-h-11 cursor-pointer font-semibold text-ink">See the email parents receive</summary>
        <p className="mt-3 text-sm font-bold text-ink">Subject: {preview.subject}</p>
        <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-sm text-ink-soft">{preview.text}</pre>
      </details>

      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" onClick={prepare} disabled={off} className="btn-secondary min-h-11">
          {busy === "prepare" ? <><Spinner className="h-4 w-4" /> Preparing…</> : "Prepare the list"}
        </button>
        {busy === "send" ? (
          <button type="button" onClick={() => (stop.current = true)} className="btn-secondary min-h-11">
            <Spinner className="h-4 w-4" /> Sending… Stop
          </button>
        ) : confirming ? (
          <>
            <button type="button" onClick={send} className="btn-primary min-h-11">
              Yes, email {waiting} {waiting === 1 ? "parent" : "parents"}
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="btn-secondary min-h-11">
              Cancel
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} disabled={off || waiting === 0} className="btn-primary min-h-11">
            Send the emails
          </button>
        )}
      </div>

      {message && (
        <p role="status" className="mt-3 text-sm font-semibold text-ink">
          {message}
        </p>
      )}
    </section>
  );
}
