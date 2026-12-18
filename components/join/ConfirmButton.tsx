"use client";

import React, { useEffect, useRef, useState } from "react";
import { Spinner } from "@/components/ui/Spinner";
import { timeoutSignal } from "@/lib/timeout-signal";

/** One conditional database write; past this the confirm may still have gone through. */
const SUBMIT_TIMEOUT_MS = 30_000;

/** The button on /confirm/<token>. It posts the token to /api/confirm; opening the page alone changes nothing. */
export function ConfirmButton({ token, name }: { token: string; name: string }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A used or expired link: pressing again can only use up the attempt count.
  const [spent, setSpent] = useState(false);
  // State updates land after a re-render; the ref stops a second click at once.
  const sending = useRef(false);
  const thanks = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (done) thanks.current?.focus();
  }, [done]);

  const confirm = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
        signal: timeoutSignal(SUBMIT_TIMEOUT_MS),
      });
      if (res.ok) {
        setDone(true);
        return;
      }
      if (res.status === 404) setSpent(true);
      const data = (await res.json().catch(() => ({}))) as { error?: unknown };
      setError(typeof data.error === "string" && data.error ? data.error : "This could not be confirmed. Please try again.");
    } catch (err) {
      const timedOut = err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");
      setError(timedOut
        ? "This is taking longer than usual, and it may already be confirmed. Please reload the page to check."
        : "We could not reach the server. Please check your connection and try again.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div role="status" className="animate-rise">
        <h2 ref={thanks} tabIndex={-1} className="font-display text-2xl font-bold text-ink focus:outline-none">
          {name} is confirmed.
        </h2>
        <p className="mt-2 text-ink-soft">Thank you. Nothing more is needed from you.</p>
      </div>
    );
  }

  return (
    <>
      {error && (
        <p role="alert" className="mb-4 rounded-xl border border-clay/30 bg-clay/10 p-4 text-sm font-bold text-clay-dark">
          {error}
        </p>
      )}
      {!spent && (
        <button type="button" onClick={confirm} disabled={busy} className="btn-primary inline-flex min-h-12 w-full justify-center">
          {busy ? <><Spinner /> Confirming...</> : `Confirm ${name}`}
        </button>
      )}
    </>
  );
}
