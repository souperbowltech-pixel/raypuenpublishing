"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  BOOK2_QUIZ, BOOK2_TOTAL, NC_BOOK2_CERTIFICATE_DOWNLOAD_NAME, NC_BOOK2_CERTIFICATE_PDF, NC_BOOK2_CERTIFICATE_PREVIEW,
  START, answer, back, finished,
} from "@/lib/graduation";

/**
 * The Book 2 graduation quiz on /graduation/book-2. A parent reads each
 * question aloud; the child taps an answer. A wrong tap shows Ray's hint, a
 * right one earns 100 points. At 400 the colour certificate is ready to download.
 */
export function GraduationQuiz() {
  const [state, setState] = useState(START);
  const done = finished(state);
  const heading = useRef<HTMLHeadingElement>(null);

  // Each new question, and the certificate, is read out from its heading.
  useEffect(() => {
    heading.current?.focus();
  }, [state.index]);

  if (done) {
    return (
      <div role="status" className="animate-rise text-center">
        <p className="eyebrow">Score: {state.points} / {BOOK2_TOTAL} points</p>
        <h2 ref={heading} tabIndex={-1} className="mt-2 font-display text-3xl font-black text-ink focus:outline-none sm:text-4xl">
          Congratulations, Young Ambassador for Christ!
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-ink-soft">
          You finished Book 2: Babylon, The Palace Test. Download your full colour certificate, print it, and add it to your portfolio folder.
        </p>
        <a href={NC_BOOK2_CERTIFICATE_PDF} download={NC_BOOK2_CERTIFICATE_DOWNLOAD_NAME} className="btn-primary mt-8 inline-flex min-h-12 px-8 py-3.5 text-base">
          Download the Certificate (PDF)
        </a>
        <div className="mx-auto mt-10 max-w-md overflow-hidden rounded-2xl border-2 border-ink/10 shadow-card">
          <Image src={NC_BOOK2_CERTIFICATE_PREVIEW} alt="The Neighborhood Chronicles Book 2 certificate of achievement in full color"
            width={901} height={1166} className="h-auto w-full" />
        </div>
        <div className="mx-auto mt-10 max-w-xl rounded-2xl bg-paper-deep p-6 text-left text-sm text-ink-soft">
          <h3 className="font-display text-lg font-bold text-ink">Printing tips</h3>
          <ul className="mt-3 list-disc space-y-1.5 pl-5">
            <li>Use US Letter paper (8.5 x 11 inches) and a color printer.</li>
            <li>Choose &quot;Actual size&quot; or &quot;Fit to page&quot; in the print window.</li>
            <li>Thick or photo paper makes the colors brighter and the certificate last longer.</li>
            <li>On an iPhone or iPad, the PDF opens on screen: tap Share, then Print or Save to Files.</li>
            <li>No printer at home? Any print shop or library can print the PDF for you.</li>
          </ul>
        </div>
      </div>
    );
  }

  const question = BOOK2_QUIZ[state.index];
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-ink-soft">
        <span>Question {state.index + 1} of {BOOK2_QUIZ.length}</span>
        <span aria-live="polite">{state.points} / {BOOK2_TOTAL} points</span>
      </div>
      <h2 ref={heading} tabIndex={-1} className="mt-3 font-display text-2xl font-bold leading-snug text-ink focus:outline-none">
        {question.question}
      </h2>
      <ul className="mt-6 space-y-3">
        {question.options.map((option, i) => (
          <li key={option}>
            <button type="button" onClick={() => setState((s) => answer(s, i))}
              className="min-h-12 w-full rounded-2xl border-2 border-ink/15 bg-white px-5 py-3 text-left text-base font-semibold text-ink hover:border-spruce focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
              <span aria-hidden="true" className="mr-2 font-black text-clay">{String.fromCharCode(65 + i)})</span>
              {option}
            </button>
          </li>
        ))}
      </ul>
      {state.hint && (
        <p role="alert" className="mt-5 rounded-xl border border-clay/30 bg-clay/10 p-4 text-base font-semibold text-clay-dark">
          Not quite. Here is a hint: {state.hint}
        </p>
      )}
      {state.index > 0 && (
        <button type="button" onClick={() => setState(back)} className="btn-secondary mt-6 inline-flex min-h-11">
          Back
        </button>
      )}
    </div>
  );
}
