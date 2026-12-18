"use client";

import React, { useEffect, useRef, useState } from "react";
import { Spinner } from "@/components/ui/Spinner";
import { timeoutSignal } from "@/lib/timeout-signal";

/** One conditional write and two emails side by side; past this it may still have gone through. */
const SUBMIT_TIMEOUT_MS = 30_000;

type Done = { name: string; link: string; churchLink: string | null; handbills: { label: string; href: string }[] };

/**
 * The button on /share/confirm/<token>. It posts the token to /api/share/confirm
 * and then shows the sharer's own link and handbills. Opening the page alone
 * confirms nothing.
 */
export function ShareConfirm({ token }: { token: string }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [spent, setSpent] = useState(false);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const sending = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (done) heading.current?.focus();
  }, [done]);

  const confirm = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/share/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
        signal: timeoutSignal(SUBMIT_TIMEOUT_MS),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<Done> & { error?: unknown };
      if (res.ok && typeof data.link === "string" && typeof data.name === "string" && Array.isArray(data.handbills)) {
        setDone({ name: data.name, link: data.link, churchLink: typeof data.churchLink === "string" ? data.churchLink : null, handbills: data.handbills });
        return;
      }
      if (res.status === 404) setSpent(true);
      setError(typeof data.error === "string" && data.error ? data.error : "This could not be confirmed. Please try again.");
    } catch (err) {
      const timedOut = err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");
      setError(timedOut
        ? "This is taking longer than usual, and it may already be confirmed. Please check your inbox for your link."
        : "We could not reach the server. Please check your connection and try again.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  }

  if (done) {
    return (
      <div role="status" className="animate-rise">
        <h2 ref={heading} tabIndex={-1} className="font-display text-2xl font-bold text-ink focus:outline-none">
          Thank you, {done.name}. This is your own link.
        </h2>
        <p className="mt-4 break-all rounded-xl bg-ink/5 p-4 font-mono text-sm text-ink">{done.link}</p>
        <button type="button" onClick={() => copy(done.link)} className="btn-primary mt-4 inline-flex min-h-11">Copy link</button>
        <p aria-live="polite" className="mt-2 text-sm text-ink-soft">
          {copied === "yes" ? "Copied." : copied === "failed" ? "Could not copy. Please select the link and copy it by hand." : ""}
        </p>
        <p className="mt-4 text-ink-soft">Your print-ready handbill, with this link as its QR code:</p>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {done.handbills.map((h) => (
            <li key={h.href}><a href={h.href} className="inline-flex min-h-11 items-center font-semibold text-ink underline">{h.label}</a></li>
          ))}
        </ul>
        {done.churchLink && (
          <>
            <p className="mt-4 text-ink-soft">If a church wants to join through you, send it this link. It is registered as brought in by you:</p>
            <p className="mt-2 break-all rounded-xl bg-ink/5 p-4 font-mono text-sm text-ink">{done.churchLink}</p>
          </>
        )}
        <p className="mt-4 text-sm text-ink-soft">We also emailed you {done.churchLink ? "these links" : "this link"}, so you can find {done.churchLink ? "them" : "it"} again.</p>
      </div>
    );
  }

  return (
    <>
      {error && (
        <p role="alert" className="mb-4 rounded-xl border border-clay/30 bg-clay/10 p-4 text-sm font-bold text-clay-dark">{error}</p>
      )}
      {!spent && (
        <button type="button" onClick={confirm} disabled={busy} className="btn-primary inline-flex min-h-12 w-full justify-center">
          {busy ? <><Spinner /> Confirming...</> : "Confirm my email"}
        </button>
      )}
    </>
  );
}
