"use client";

import React, { useEffect, useRef, useState } from "react";
import { Spinner } from "@/components/ui/Spinner";
import { LEVEL_LABEL, type PartnerLevel } from "@/lib/partner-levels";
import { timeoutSignal } from "@/lib/timeout-signal";

type Field = "name" | "countries" | "contactName" | "contactEmail";
const FIELDS: Field[] = ["name", "countries", "contactName", "contactEmail"];

/** Checked here only so an empty form is answered at once, in the order the server checks them. */
const REQUIRED: [Field, string][] = [
  ["name", "Please enter a name of 2 to 120 characters."],
  ["contactName", "Please enter the name of the person we should contact."],
  ["contactEmail", "Please enter an email address, so we can send you your own link."],
];

/** The server saves, then sends up to three emails (8 s each, side by side). Past this the sign up may still have arrived. */
const SUBMIT_TIMEOUT_MS = 30_000;

type FormError = { field: Field | null; message: string };
type Done = { name: string; link: string; handbill: string | null };

/**
 * The sign up form on /join/<code>. It posts to /api/join, which places the
 * new body under the link's owner and answers with the new body's own link.
 */
export function JoinForm({ code, level, endpoint = "/api/join" }: { code: string; level: PartnerLevel; endpoint?: string }) {
  const [fields, setFields] = useState<Record<Field, string>>({ name: "", countries: "", contactName: "", contactEmail: "" });
  // The honeypot: hidden from people, filled in by bots.
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const [error, setError] = useState<FormError | null>(null);
  // State updates land after a re-render; the ref stops a second submit at once.
  const sending = useRef(false);
  const thanks = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (error?.field) document.getElementById(`jf-${error.field}`)?.focus();
  }, [error]);

  useEffect(() => {
    if (done) thanks.current?.focus();
  }, [done]);

  const set = (field: Field) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setFields((prev) => ({ ...prev, [field]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending.current) return;

    const missing = REQUIRED.find(([field]) => !fields[field].trim());
    if (missing) {
      setError({ field: missing[0], message: missing[1] });
      return;
    }

    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, code, website }),
        signal: timeoutSignal(SUBMIT_TIMEOUT_MS),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: unknown; field?: unknown; name?: unknown; link?: unknown; handbill?: unknown };
      if (res.ok) {
        if (typeof data.link === "string" && typeof data.name === "string") {
          setDone({ name: data.name, link: data.link, handbill: typeof data.handbill === "string" ? data.handbill : null });
        } else {
          // The honeypot answer carries no link; a person never sees this.
          setError({ field: null, message: "We could not complete your sign up. Please try again." });
        }
        return;
      }
      const field = FIELDS.find((key) => key === data.field) ?? null;
      const message = typeof data.error === "string" && data.error ? data.error : "We could not complete your sign up. Please try again.";
      setError({ field, message });
    } catch (err) {
      const timedOut = err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");
      setError({
        field: null,
        message: timedOut
          ? "This is taking longer than usual, and your sign up may already have arrived. Please check your email before trying again."
          : "We could not reach the server. Please check your connection and try again.",
      });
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
      <div role="status" className="animate-rise text-center">
        <h2 ref={thanks} tabIndex={-1} className="font-display text-2xl font-bold text-ink focus:outline-none">
          {done.name} is registered.
        </h2>
        <p className="mt-3 text-ink-soft">
          {level === "church"
            ? "This is your church's own link for families. Share it with them; each family that comes through it is counted for your church."
            : "This is your own link. Send it to the bodies under you; each one that signs up through it is placed under you."}
        </p>
        <p className="mt-4 break-all rounded-xl bg-ink/5 p-4 font-mono text-sm text-ink">{done.link}</p>
        <button type="button" onClick={() => copy(done.link)} className="btn-primary mt-4 inline-flex min-h-11">
          Copy link
        </button>
        <p aria-live="polite" className="mt-2 text-sm text-ink-soft">
          {copied === "yes" ? "Copied." : copied === "failed" ? "Could not copy. Please select the link and copy it by hand." : ""}
        </p>
        {done.handbill && (
          <p className="mt-4 text-sm text-ink-soft">
            Your print-ready handbill, with this link as its QR code, can be downloaded{" "}
            <a href={done.handbill} className="font-semibold text-ink underline">here</a> once your church is confirmed.
          </p>
        )}
        <p className="mt-4 text-sm text-ink-soft">We also emailed this link to the address you gave. Your registration is saved as pending until it is confirmed.</p>
      </div>
    );
  }

  const labelClass = "mb-1 block text-xs font-bold uppercase tracking-wider text-ink-soft";
  const star = <span aria-hidden="true"> *</span>;
  const errorProps = (field: Field) =>
    error?.field === field ? { "aria-invalid": true as const, "aria-describedby": `jf-${field}-error` } : {};
  const fieldError = (field: Field) =>
    error?.field === field ? (
      <p id={`jf-${field}-error`} className="mt-1 text-sm font-semibold text-clay-dark">{error.message}</p>
    ) : null;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <p className="text-sm text-ink-soft">Fields marked * are required.</p>
      <div>
        <label htmlFor="jf-name" className={labelClass}>Name of your {LEVEL_LABEL[level]}{star}</label>
        <input id="jf-name" type="text" required autoComplete="organization" maxLength={120}
          value={fields.name} onChange={set("name")} {...errorProps("name")} className="input min-h-11 text-sm" />
        {fieldError("name")}
      </div>
      {level === "division" && (
        <div>
          <label htmlFor="jf-countries" className={labelClass}>Countries (two-letter codes, for example US, CA)</label>
          <input id="jf-countries" type="text" autoComplete="off" maxLength={200}
            value={fields.countries} onChange={set("countries")} {...errorProps("countries")} className="input min-h-11 text-sm" />
          {fieldError("countries")}
        </div>
      )}
      <div>
        <label htmlFor="jf-contactName" className={labelClass}>Contact person{star}</label>
        <input id="jf-contactName" type="text" required autoComplete="name" maxLength={100}
          value={fields.contactName} onChange={set("contactName")} {...errorProps("contactName")} className="input min-h-11 text-sm" />
        {fieldError("contactName")}
      </div>
      <div>
        <label htmlFor="jf-contactEmail" className={labelClass}>Contact email{star}</label>
        <input id="jf-contactEmail" type="email" required autoComplete="email" maxLength={254}
          value={fields.contactEmail} onChange={set("contactEmail")} {...errorProps("contactEmail")} className="input min-h-11 text-sm" />
        {fieldError("contactEmail")}
      </div>

      {/* Password managers fill every box they can see; the ignore marks keep them off this one. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="jf-website">Leave this empty</label>
        <input id="jf-website" type="text" tabIndex={-1} autoComplete="off" data-lpignore="true" data-1p-ignore="true"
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
        {busy ? <><Spinner /> Registering...</> : `Register my ${LEVEL_LABEL[level]}`}
      </button>
    </form>
  );
}
