import type { Metadata } from "next";
import { SiteHeader } from "@/components/retail/SiteHeader";
import { SiteFooter } from "@/components/retail/SiteFooter";
import { GraduationQuiz } from "@/components/graduation/GraduationQuiz";

/**
 * puenpublishing.com/graduation/book-2: the Book 2 graduation quiz and colour
 * certificate, named in the Book 2 Parent's Guide. Static: nothing here reads
 * the database.
 */
export const metadata: Metadata = {
  title: "Book 2 Graduation | The Neighborhood Chronicles",
  // A destination printed in the Guide, not a page for search results.
  robots: { index: false, follow: true },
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
              Answer all four to unlock the full colour certificate.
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
