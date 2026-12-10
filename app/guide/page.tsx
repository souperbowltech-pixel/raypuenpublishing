"use client";

import React, { useState } from "react";
import Link from "next/link";
import { SiteHeader } from "@/components/retail/SiteHeader";
import { SiteFooter } from "@/components/retail/SiteFooter";
import { PATROL_BUNDLE_PRICE, BOOK_KIT_PRICE, PARENTS_GUIDE_BOOK2_PRICE, formatCurrency } from "@/lib/pricing";
import { FAMILIES_FOR_FREE_GUIDE, PARENT_GUIDES, type GuideSeries } from "@/lib/guides";
import { GuideCard } from "@/components/guide/GuideCard";
import { Spinner } from "@/components/ui/Spinner";
import { Reveal } from "@/components/ui/Reveal";

const SERIES: { id: GuideSeries; name: string }[] = [
  { id: "neighborhood", name: "The Neighborhood Chronicles" },
  { id: "geezy", name: "The Adventures of Geezy Goober" },
];

export default function ParentsGuidePage() {
  /** "patrol", or the slug of the Guide whose checkout is starting. */
  const [loadingType, setLoadingType] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCheckout = async (type: string) => {
    setLoadingType(type);
    setError(null);
    try {
      const endpoint = type === "patrol" ? "/api/checkout/patrol" : "/api/checkout/guide";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(type === "patrol" ? {} : { guide: type }),
      });
      const data = await res.json();
      if (res.ok && data?.url) {
        window.location.href = data.url;
        return;
      }
      setError(data?.error || "Could not start checkout. Please try again.");
    } catch {
      setError("Network error. Please check your connection.");
    }
    setLoadingType(null);
  };

  return (
    <>
      <SiteHeader />
      <main className="min-h-screen bg-paper px-4 py-12 sm:py-16">
        <div className="mx-auto max-w-4xl">
          {/* Header Banner */}
          <div className="text-center">
            <span className="eyebrow">Companion Curriculum &amp; Leadership</span>
            <h1 className="mt-2 text-3xl sm:text-5xl font-black font-display text-ink">
              A Parent&apos;s Guide for every book
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-base sm:text-lg text-ink-soft leading-relaxed">
              Each book has its own Parent&apos;s Guide, a download with the book&apos;s colour cover. How you get it depends on the book:
            </p>
            <ul className="mx-auto mt-4 max-w-xl space-y-1.5 text-left text-sm text-ink sm:text-base">
              <li><strong>Book 1:</strong> free when {FAMILIES_FOR_FREE_GUIDE} other families join through you (opening soon).</li>
              <li><strong>Book 2:</strong> {formatCurrency(PARENTS_GUIDE_BOOK2_PRICE)}.</li>
              <li><strong>Book 3 onward:</strong> included in the {formatCurrency(BOOK_KIT_PRICE)} book kit (opens with Book 3).</li>
            </ul>
          </div>

          {error && (
            <div className="mt-6 rounded-xl bg-clay/10 border border-clay/30 p-4 text-center text-sm font-bold text-clay-dark">
              {error}
            </div>
          )}

          {SERIES.map((series) => (
            <section key={series.id} className="mt-12" aria-labelledby={`guides-${series.id}`}>
              <h2 id={`guides-${series.id}`} className="font-display text-2xl font-bold text-ink">{series.name}</h2>
              <Reveal className="mt-6 grid grid-cols-1 gap-8 md:grid-cols-2">
                {PARENT_GUIDES.filter((guide) => guide.series === series.id).map((guide) => (
                  <GuideCard
                    key={guide.slug}
                    guide={guide}
                    loading={loadingType === guide.slug}
                    disabled={loadingType !== null}
                    onBuy={handleCheckout}
                  />
                ))}
              </Reveal>
            </section>
          ))}

          <Reveal className="mt-12 grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Option 2: Chief Scout Patrol Leader ($10.00 Bundle) */}
            <div className="rounded-3xl border-3 border-crayon-gold bg-gradient-to-b from-crayon-goldsoft/40 via-paper to-spruce/10 p-6 sm:p-8 shadow-book flex flex-col justify-between relative">
              <div className="absolute -top-3.5 right-6">
                <span className="rounded-full bg-crayon-gold px-3 py-1 text-xs font-black uppercase tracking-wider text-ink shadow-sm">
                  ★ Most Popular · Loss Leader
                </span>
              </div>

              <div>
                <span className="inline-block rounded-full bg-spruce/20 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-spruce-dark mb-3">
                  Patrol Leader Mission
                </span>
                <h3 className="text-2xl font-bold font-display text-ink">
                  Chief Scout Patrol Bundle
                </h3>
                <div className="mt-4 flex items-baseline gap-2">
                  <span className="text-4xl font-black font-display text-spruce-dark">
                    {formatCurrency(PATROL_BUNDLE_PRICE)}
                  </span>
                  <span className="text-sm font-semibold text-ink-soft">special bundle</span>
                </div>
                <p className="mt-4 text-sm text-ink-soft leading-relaxed">
                  Gift 3 Explorer memberships to friends, families, or homeschool peers. When all 3 register, earn the <strong>Printed Parent&apos;s Guide</strong> completely free!
                </p>

                <ul className="mt-6 space-y-2.5 text-sm text-ink">
                  <li className="flex items-center gap-2">
                    <span className="text-spruce font-bold">✓</span> <strong>3 Gift Membership QR Codes</strong> to share
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="text-spruce font-bold">✓</span> Dedicated <strong>Patrol Leader Hub</strong> to track friends
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="text-spruce font-bold">✓</span> <strong>Free Printed Guide</strong> upon 3 family signups
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="text-spruce font-bold">✓</span> Fast-track your child&apos;s Biblical 700 fleet mission
                  </li>
                </ul>
              </div>

              <button
                type="button"
                onClick={() => handleCheckout("patrol")}
                disabled={loadingType !== null}
                className="btn-primary w-full mt-8 py-3.5 text-base bg-spruce hover:bg-spruce-dark text-paper font-black"
              >
                {loadingType === "patrol" ? <><Spinner className="h-4 w-4" /> Connecting to Checkout…</> : "Join Chief Scout Patrol ($10.00)"}
              </button>
            </div>
          </Reveal>

          <div className="mt-12 text-center text-xs text-ink-soft">
            <Link href="/" className="inline-flex min-h-11 items-center font-semibold text-spruce hover:underline">
              ← Return to Book 1 Storefront
            </Link>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
