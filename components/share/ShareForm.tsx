"use client";

import React, { useEffect, useRef, useState } from "react";
import { Spinner } from "@/components/ui/Spinner";
import { timeoutSignal } from "@/lib/timeout-signal";

type Field = "name" | "email";

/** The server saves, then sends one email. Past this it may still have gone out. */
const SUBMIT_TIMEOUT_MS = 30_000;

type FormError = { field: Field | null; message: string };

/**
 * The form on /share. It posts to /api/share, which emails the person a
 * confirm link (or, once confirmed, their own link again). No link is ever
 * shown here: it reaches its owner's inbox only.
 */
export function ShareForm() {
  const [fields, setFields] = useState<Record<Field, string>>({ name: "", email: "" });
  // The honeypot: hidden from people, filled in by bots.
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<FormError | null>(null);
  // State updates land after a re-render; the ref stops a second submit at once.
  const sending = useRef(false);
  const thanks = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (error?.field) document.getElementById(`sf-${error.field}`)?.focus();
  }, [error]);

  useEffect(() => {
    if (sent) thanks.current?.focus();
  }, [sent]);

  const set = (field: Field) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setFields((prev) => ({ ...prev, [field]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending.current) return;
    if (!fields.name.trim()) return setError({ field: "name", message: "Please enter your name." });
    if (!fields.email.trim()) return setError({ field: "email", message: "Please enter your email address, so we can send you your link." });

    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, website }),
        signal: timeoutSignal(SUBMIT_TIMEOUT_MS),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: unknown; field?: unknown; message?: unknown };
      if (res.ok) {
        setSent(typeof data.message === "string" ? data.message : "Check your inbox: we have sent you an email to get your own link.");
        return;
      }
      const field = data.field === "name" || data.field === "email" ? data.field : null;
      setError({ field, message: typeof data.error === "string" && data.error ? data.error : "We could not send your link. Please try again." });
    } catch (err) {
      const timedOut = err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");
      setError({
        field: null,
        message: timedOut
          ? "This is taking longer than usual, and your link may already be on its way. Please check your inbox before trying again."
          : "We could not reach the server. Please check your connection and try again.",
      });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div role="status" className="animate-rise text-center">
        <h2 ref={thanks} tabIndex={-1} className="font-display text-2xl font-bold text-ink focus:outline-none">Thank you.</h2>
        <p className="mt-3 text-ink-soft">{sent}</p>
      </div>
    );
  }

  const labelClass = "mb-1 block text-xs font-bold uppercase tracking-wider text-ink-soft";
  const errorProps = (field: Field) =>
    error?.field === field ? { "aria-invalid": true as const, "aria-describedby": `sf-${field}-error` } : {};
  const fieldError = (field: Field) =>
    error?.field === field ? <p id={`sf-${field}-error`} className="mt-1 text-sm font-semibold text-clay-dark">{error.message}</p> : null;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div>
        <label htmlFor="sf-name" className={labelClass}>Your name</label>
        <input id="sf-name" type="text" required autoComplete="name" maxLength={60}
          value={fields.name} onChange={set("name")} {...errorProps("name")} className="input min-h-11 text-sm" />
        {fieldError("name")}
      </div>
      <div>
        <label htmlFor="sf-email" className={labelClass}>Your email</label>
        <input id="sf-email" type="email" required autoComplete="email" maxLength={254}
          value={fields.email} onChange={set("email")} {...errorProps("email")} className="input min-h-11 text-sm" />
        {fieldError("email")}
      </div>

      {/* Password managers fill every box they can see; the ignore marks keep them off this one. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="sf-website">Leave this empty</label>
        <input id="sf-website" type="text" tabIndex={-1} autoComplete="off" data-lpignore="true" data-1p-ignore="true"
          value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>

      {error && (
        <p role="alert" className={error.field === null
          ? "rounded-xl border border-clay/30 bg-clay/10 p-4 text-center text-sm font-bold text-clay-dark"
          : "sr-only"}>
          {error.message}
        </p>
      )}

      <button type="submit" disabled={busy} className="btn-primary inline-flex min-h-12 w-full justify-center">
        {busy ? <><Spinner /> Sending...</> : "Email me my link"}
      </button>
    </form>
  );
}
