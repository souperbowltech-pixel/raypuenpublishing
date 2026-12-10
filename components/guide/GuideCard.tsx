import React from "react";
import { guideOffer, type ParentGuide } from "@/lib/guides";
import { formatCurrency } from "@/lib/pricing";
import { Spinner } from "@/components/ui/Spinner";

/**
 * One book's Parent's Guide and how a family gets it. Only a Book 2 Guide is
 * sold on its own, and only once its file is in the library: anything else
 * shows its rule and no button, so the page never takes money for a file that
 * cannot be sent.
 */
export function GuideCard({ guide, loading, disabled, onBuy }: {
  guide: ParentGuide;
  /** This card's checkout is starting. */
  loading: boolean;
  /** Any checkout on the page is starting. */
  disabled: boolean;
  onBuy: (slug: string) => void;
}) {
  const offer = guideOffer(guide.book);
  const forSale = offer.kind === "paid" && guide.available;

  return (
    <div className="flex flex-col justify-between rounded-3xl border-2 border-ink/10 bg-paper-deep p-6 shadow-card sm:p-8">
      <div>
        <span className="mb-3 inline-block rounded-full bg-spruce/10 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-spruce-dark">
          Book {guide.book}
        </span>
        <h3 className="font-display text-xl font-bold text-ink sm:text-2xl">{guide.title}</h3>
        <p className="mt-4 text-sm leading-relaxed text-ink">
          {offer.kind === "free-after-families" && (
            <>
              <strong>Free</strong> when {offer.families} other families join through you.
            </>
          )}
          {offer.kind === "paid" && (
            <>
              <strong className="font-display text-2xl">{formatCurrency(offer.price)}</strong>, a download in full colour.
            </>
          )}
          {offer.kind === "in-kit" && <>Included in the {formatCurrency(offer.price)} book kit.</>}
        </p>
        {!guide.available && <p className="mt-2 text-sm font-semibold text-ink-soft">Coming soon</p>}
      </div>

      {forSale && (
        <button
          type="button"
          onClick={() => onBuy(guide.slug)}
          disabled={disabled}
          className="btn-primary mt-8 w-full py-3.5 text-base"
        >
          {loading ? <><Spinner className="h-4 w-4" /> Connecting to Checkout…</> : `Buy the Guide (${formatCurrency(offer.price)})`}
        </button>
      )}
    </div>
  );
}
