import type { Metadata } from "next";
import { NC_BOOK2_CERTIFICATE_PREVIEW } from "@/lib/graduation";
import { SiteHeader } from "@/components/retail/SiteHeader";
import { SiteFooter } from "@/components/retail/SiteFooter";
import { GraduationQuiz } from "@/components/graduation/GraduationQuiz";

/**
 * puenpublishing.com/graduation/book-2: the Book 2 graduation quiz and color
 * certificate, named in the Book 2 Parent's Guide. Static: nothing here reads
 * the database.
 */
const TITLE = "Book 2 Graduation | The Neighborhood Chronicles";
const DESCRIPTION = "The Book 2 graduation quiz for The Neighborhood Chronicles: answer four questions and download the full color certificate.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  // A destination printed in the Guide, not a page for search results.
  robots: { index: false, follow: true },
  // Its own share card, so a parent sharing it does not show the Book 1 card.
  openGraph: {
    type: "website",
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: NC_BOOK2_CERTIFICATE_PREVIEW, width: 901, height: 1166, alt: "The Neighborhood Chronicles Book 2 certificate" }],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [NC_BOOK2_CERTIFICATE_PREVIEW] },
};

export default function GraduationBook2Page() {
  return (
    <>
      <SiteHeader />
      <main className="min-h-screen bg-paper px-4 py-12 sm:py-16">
        <div className="mx-auto max-w-2xl">
          <div className="text-center">
            <span className="eyebrow">The Neighborhood Chronicles, Book 2</span>
            <h1 className="mt-2 font-display text-3xl font-black text-ink sm:text-5xl">Graduation Quiz</h1>
            <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-ink-soft sm:text-lg">
              Parents, read each question aloud. If your child is not sure, a hint will help them find the answer.
              Answer all four to unlock the full color certificate.
            </p>
          </div>
          <div className="mt-10 rounded-2xl border border-ink/15 bg-white p-6 sm:p-8">
            <GraduationQuiz />
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
