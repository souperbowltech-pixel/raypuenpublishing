import Link from "next/link";
import { siteMeta } from "@/lib/book";

/**
 * Public site header. Note: the institutional portal (/institutions) is
 * intentionally NOT linked here, it is reachable by direct URL only.
 *
 * The section links start with "/" because the header is also shown on
 * /certificate and /guide, where a bare "#buy" points at nothing.
 *
 * `reserve` comes from a server page (isStripeTestMode): while payments are in
 * test mode the home page shows the reserve form, so the button says so. Client
 * pages cannot read the Stripe key, so they keep "Buy Now", which still lands on
 * that form.
 */
export function SiteHeader({ reserve = false }: { reserve?: boolean }) {
  return (
    <header className="sticky top-0 z-30 border-b border-ink/10 bg-paper/85 backdrop-blur">
      <div className="container-page flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
        <Link href="/" className="flex min-h-11 min-w-0 flex-1 flex-wrap items-baseline gap-2 py-1.5">
          <span className="break-words font-display text-2xl font-bold text-ink">
            {siteMeta.name}
          </span>
          <span className="hidden text-xs font-semibold uppercase tracking-[0.18em] text-clay sm:inline">
            Coloring Books
          </span>
        </Link>
        <nav className="flex items-center gap-6 text-sm font-semibold text-ink-soft">
          <a href="/#gallery" className="hidden min-h-11 items-center hover:text-ink sm:inline-flex">
            Gallery
          </a>
          <a href="/#details" className="hidden min-h-11 items-center hover:text-ink sm:inline-flex">
            Details
          </a>
          <a href="/#buy" className="btn-primary min-h-11 !px-5 !py-2 text-sm">
            {reserve ? "Reserve Now" : "Buy Now"}
          </a>
        </nav>
      </div>
    </header>
  );
}
