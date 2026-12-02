"use client";

import { useState } from "react";
import { formatCurrency } from "@/lib/pricing";
import { PRINTED_BOOKS, type PrintedBookKey } from "@/lib/checkout";
import { RESERVATION_MAX_COPIES } from "@/lib/reservations";
import { Spinner } from "@/components/ui/Spinner";
import { WorldCharacter } from "@/components/world/WorldCharacter";
import { WORLD_LAYER } from "@/lib/world";

type Status = { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "error"; message: string };

/**
 * Shown in place of the buy box while card payments are in test mode, so a
 * parent who arrives from Ray's notices can still say "I want this book".
 * The page switches back to the buy box by itself once Stripe is live.
 */
export function ReserveBox({ book = "geezy-book-1", id = "buy" }: { book?: PrintedBookKey; id?: string }) {
  const { unitAmountCents } = PRINTED_BOOKS[book];
  // The waving Geezy belongs to Geezy's own box, as on the buy box it stands in for.
  const showGeezy = WORLD_LAYER.enabled && book === "geezy-book-1";
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status.kind === "saving") return;
    const form = new FormData(event.currentTarget);
    setStatus({ kind: "saving" });
    try {
      const res = await fetch("/api/reserve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.get("name"),
          email: form.get("email"),
          copies: form.get("copies"),
          website: form.get("website"),
          book,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) setStatus({ kind: "saved" });
      else setStatus({ kind: "error", message: data.error || "We could not save your reservation. Please try again." });
    } catch {
      setStatus({ kind: "error", message: "We could not reach the website. Please check your connection and try again." });
    }
  }

  return (
    <div
      id={id}
      data-world-trigger={showGeezy ? "" : undefined}
      className="relative rounded-xl2 border border-ink/10 bg-paper p-6 shadow-card"
    >
      <p className="eyebrow">Reserve your copy</p>
      <p className="font-display text-4xl font-bold text-ink">{formatCurrency(unitAmountCents / 100)}</p>
      <p className="mt-2 text-sm text-ink-soft">
        Ordering opens soon. Reserve now and we will email you the moment your book can be ordered. Nothing to pay today.
      </p>

      {status.kind === "saved" ? (
        <p role="status" className="mt-5 rounded-lg bg-spruce-light px-4 py-3 font-semibold text-spruce-dark">
          Thank you! Your copy is reserved. We will email you when ordering opens.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="mt-5 space-y-3">
          <div>
            <label htmlFor={`${id}-name`} className="block text-sm font-semibold text-ink">Your name</label>
            <input id={`${id}-name`} name="name" required maxLength={100} autoComplete="name" className="input mt-1 w-full" />
          </div>
          <div>
            <label htmlFor={`${id}-email`} className="block text-sm font-semibold text-ink">Email</label>
            <input id={`${id}-email`} name="email" type="email" required maxLength={254} autoComplete="email" className="input mt-1 w-full" />
          </div>
          <div>
            <label htmlFor={`${id}-copies`} className="block text-sm font-semibold text-ink">Copies</label>
            <input
              id={`${id}-copies`}
              name="copies"
              type="number"
              min={1}
              max={RESERVATION_MAX_COPIES}
              defaultValue={1}
              required
              className="input mt-1 w-24"
            />
          </div>
          {/* Hidden from people; only a form-filling bot puts anything here. */}
          <div aria-hidden className="hidden">
            <label htmlFor={`${id}-website`}>Website</label>
            <input id={`${id}-website`} name="website" tabIndex={-1} autoComplete="off" />
          </div>
          <button
            type="submit"
            disabled={status.kind === "saving"}
            className="btn-primary w-full text-lg flex items-center justify-center gap-2 disabled:opacity-75"
          >
            {status.kind === "saving" ? (
              <>
                <Spinner className="h-5 w-5 text-paper" />
                Saving...
              </>
            ) : (
              "Reserve my copy"
            )}
          </button>
          {status.kind === "error" && (
            <p role="alert" className="text-center text-sm font-semibold text-clay-dark">
              {status.message}
            </p>
          )}
        </form>
      )}
      {showGeezy && <WorldCharacter placement={WORLD_LAYER.placements.buy} />}
    </div>
  );
}
