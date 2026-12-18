import type { Metadata } from "next";
import { SiteHeader } from "@/components/retail/SiteHeader";
import { SiteFooter } from "@/components/retail/SiteFooter";
import { ShareForm } from "@/components/share/ShareForm";

export const metadata: Metadata = {
  title: "Share The Neighborhood Chronicles | Puen Publishing",
  description: "Get your own link and handbill to share The Neighborhood Chronicles with families.",
};

/** /share: anyone registers for their own link and handbill, sent to their inbox. */
export default function SharePage() {
  return (
    <>
      <SiteHeader />
      <main className="min-h-screen bg-paper px-4 py-10 sm:py-16">
        <div className="mx-auto max-w-2xl">
          <p className="font-semibold text-clay">Share The Neighborhood Chronicles</p>
          <h1 className="mt-3 break-words font-display text-3xl font-bold leading-tight text-ink sm:text-4xl">
            Get your own link and handbill
          </h1>
          <p className="mt-4 text-lg leading-relaxed text-ink-soft">
            Enter your name and email. We will email you a link to confirm your email; then you get your own link and a
            print-ready handbill with its QR code. Every family who comes through your link is counted for you.
          </p>
          <div className="mt-8 rounded-2xl border border-ink/15 bg-white p-6 sm:p-8">
            <ShareForm />
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
