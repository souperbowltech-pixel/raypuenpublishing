import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import {
  BOOK2_QUIZ, BOOK2_TOTAL, NC_BOOK2_CERTIFICATE_PDF, NC_BOOK2_CERTIFICATE_PREVIEW, START, answer, back, finished,
} from "@/lib/graduation";

describe("the Book 2 quiz from Ray's Guide", () => {
  it("has four questions of three answers, worth 400 in all", () => {
    expect(BOOK2_QUIZ).toHaveLength(4);
    expect(BOOK2_TOTAL).toBe(400);
    for (const q of BOOK2_QUIZ) {
      expect(q.options).toHaveLength(3);
      expect(q.correct).toBeGreaterThanOrEqual(0);
      expect(q.correct).toBeLessThan(3);
      expect(q.hint.length).toBeGreaterThan(0);
    }
  });

  it("marks the Guide's right answers as right", () => {
    const right = BOOK2_QUIZ.map((q) => q.options[q.correct]);
    expect(right[0]).toContain("Proverbs 23:7");
    expect(right[1]).toContain("vegetables");
    expect(right[1]).toContain("pure water");
    expect(right[2]).toContain("Ten times");
    expect(right[3]).toContain("Jordan River");
  });

  it("uses no long dashes anywhere", () => {
    const longDashes = [0x2013, 0x2014].map((c) => String.fromCharCode(c));
    for (const dash of longDashes) expect(JSON.stringify(BOOK2_QUIZ)).not.toContain(dash);
  });

  it("points at a certificate and preview that are really in /public", () => {
    for (const file of [NC_BOOK2_CERTIFICATE_PDF, NC_BOOK2_CERTIFICATE_PREVIEW]) {
      expect(existsSync(path.join(process.cwd(), "public", file))).toBe(true);
    }
  });
});

describe("answering", () => {
  it("shows the hint on a wrong answer and scores nothing", () => {
    const after = answer(START, 1);
    expect(after).toEqual({ index: 0, points: 0, hint: BOOK2_QUIZ[0].hint });
  });

  it("earns 100 for a right answer, even after a hint, and moves on", () => {
    const after = answer(answer(START, 2), 0);
    expect(after).toEqual({ index: 1, points: 100, hint: null });
  });

  it("finishes at 400 after four right answers, and ignores taps after that", () => {
    let s = START;
    for (const q of BOOK2_QUIZ) s = answer(s, q.correct);
    expect(s.points).toBe(400);
    expect(finished(s)).toBe(true);
    expect(answer(s, 0)).toBe(s);
  });

  it("takes the points of the question it goes back to, so the score always matches", () => {
    const two = answer(answer(START, 0), 1);
    expect(back(two)).toEqual({ index: 1, points: 100, hint: null });
    expect(back(START)).toEqual(START);
  });
});
