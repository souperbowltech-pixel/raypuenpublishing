"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  BOOK2_QUIZ, BOOK2_TOTAL, NC_BOOK2_CERTIFICATE_DOWNLOAD_NAME, NC_BOOK2_CERTIFICATE_PDF, NC_BOOK2_CERTIFICATE_PREVIEW,
  NC_BOOK2_CERTIFICATE_SIZE, START, answer, back, finished, type QuizState,
} from "@/lib/graduation";

/**
 * A child's second tap can land on the next question before the parent has read
 * it (each right answer sits where the next question has a wrong one), so taps
 * just after a question changes are ignored.
 */
export const SETTLE_MS = 400;

/**
 * The Book 2 graduation quiz on /graduation/book-2. A parent reads each
 * question aloud; the child taps an answer. A wrong tap shows Ray's hint, a
 * right one earns 100 points. At 400 the color certificate is ready to download.
 */
export function GraduationQuiz() {
  const [state, setState] = useState<QuizState>(START);
  // The wrong answers tapped on this question, so each one is marked and every tap gets a visible answer.
  const [wrong, setWrong] = useState<number[]>([]);
  const done = finished(state);
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(state.index);
  const settledAt = useRef(0);

  // Focus moves to the new question (or the certificate) only when it changes,
  // never on first load, so the page's own heading and instructions are read first.
  useEffect(() => {
    if (shown.current === state.index) return;
    shown.current = state.index;
    settledAt.current = Date.now() + SETTLE_MS;
    heading.current?.focus({ preventScroll: false });
  }, [state.index]);

  function tap(choice: number) {
    if (Date.now() < settledAt.current) return;
    const next = answer(state, choice);
    setWrong(next.index === state.index ? (wrong.includes(choice) ? wrong : [...wrong, choice]) : []);
    setState(next);
  }

  if (done) {
    return (
      <div className="animate-rise text-center">
        <h2 ref={heading} tabIndex={-1} className="font-display text-3xl font-black text-ink focus:outline-none sm:text-4xl">
          <span className="eyebrow block">Score: {state.points} / {BOOK2_TOTAL} points</span>
          <span className="mt-2 block">Congratulations, Young Ambassador for Christ!</span>
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-ink-soft">
          You finished Book 2: Babylon, The Palace Test. Download your full color certificate, print it, and add it to your portfolio folder.
        </p>
        <a href={NC_BOOK2_CERTIFICATE_PDF} download={NC_BOOK2_CERTIFICATE_DOWNLOAD_NAME} className="btn-primary mt-8 inline-flex min-h-12 px-8 py-3.5 text-base">
          Download the Certificate (PDF, {NC_BOOK2_CERTIFICATE_SIZE})
        </a>
        <p className="mt-2 text-sm text-ink-soft">A large, print quality file: best downloaded on Wi-Fi.</p>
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
      <p className="text-right text-sm font-semibold text-ink-soft">{state.points} / {BOOK2_TOTAL} points</p>
      <h2 ref={heading} tabIndex={-1} className="mt-1 font-display text-2xl font-bold leading-snug text-ink focus:outline-none">
        <span className="block text-sm font-semibold text-ink-soft">Question {state.index + 1} of {BOOK2_QUIZ.length}</span>
        <span className="mt-2 block">{question.question}</span>
      </h2>
      <ul className="mt-6 space-y-3">
        {question.options.map((option, i) => {
          const tried = wrong.includes(i);
          return (
            <li key={`${state.index}-${i}`}>
              <button type="button" onClick={() => tap(i)} aria-disabled={tried || undefined}
                className={`min-h-12 w-full rounded-2xl border-2 px-5 py-3 text-left text-base font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                  tried ? "border-ink/10 bg-paper-deep text-ink-soft line-through" : "border-ink/15 bg-white text-ink hover:border-spruce"}`}>
                <span aria-hidden="true" className="mr-2 font-black text-clay">{String.fromCharCode(65 + i)})</span>
                {option}
                {tried && <span className="sr-only"> (not this one)</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {state.hint && (
        // Keyed by the tries so each wrong tap is announced again, gently.
        <p key={wrong.length} role="status" className="mt-5 rounded-xl border border-clay/30 bg-clay/10 p-4 text-base font-semibold text-clay-dark">
          Not quite. Here is a hint: {state.hint}
        </p>
      )}
      {state.index > 0 && (
        <button type="button" onClick={() => { setWrong([]); setState(back); }} className="btn-secondary mt-6 inline-flex min-h-11">
          Back
        </button>
      )}
    </div>
  );
}
