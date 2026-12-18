// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { GraduationQuiz, SETTLE_MS } from "@/components/graduation/GraduationQuiz";
import { BOOK2_QUIZ } from "@/lib/graduation";

/** The Book 2 graduation quiz, driven in a browser-like DOM. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// next/image needs the Next runtime; a stand-in that keeps the source and alt is enough here.
vi.mock("next/image", () => ({ default: (props: { src: string; alt: string }) => <span role="img" aria-label={props.alt} data-src={props.src} /> }));

let container: HTMLDivElement;
let root: Root;

function mount() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<GraduationQuiz />));
}
const options = () => Array.from(container.querySelectorAll("ul button")) as HTMLButtonElement[];
/** A tap after the parent has had time to read the question. */
const tap = (i: number) => {
  vi.setSystemTime(Date.now() + SETTLE_MS + 1);
  act(() => { options()[i].click(); });
};
const hint = () => container.querySelector('[role="status"]');
const heading = () => container.querySelector("h2");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("GraduationQuiz", () => {
  it("leaves focus alone on first load, so the page's own instructions are read first", () => {
    mount();
    expect(document.activeElement).not.toBe(heading());
  });

  it("shows Ray's hint on a wrong answer, marks it, and moves on when the child finds the right one", () => {
    mount();
    expect(heading()!.textContent).toContain("Question 1 of 4");
    tap(1);
    expect(hint()!.textContent).toContain(BOOK2_QUIZ[0].hint);
    expect(options()[1].getAttribute("aria-disabled")).toBe("true");
    expect(container.textContent).toContain("0 / 400 points");
    tap(0);
    expect(heading()!.textContent).toContain("Question 2 of 4");
    expect(document.activeElement).toBe(heading());
    expect(container.textContent).toContain("100 / 400 points");
    expect(hint()).toBeNull();
  });

  it("answers a second wrong tap with a fresh hint", () => {
    mount();
    tap(1);
    const first = hint();
    tap(2);
    expect(hint()).not.toBe(first);
    expect(options().filter((b) => b.getAttribute("aria-disabled") === "true")).toHaveLength(2);
  });

  it("ignores a quick second tap that would land on the next question", () => {
    mount();
    act(() => { options()[BOOK2_QUIZ[0].correct].click(); });
    // The same spot is wrong on question 2; tapped at once, it must not count.
    act(() => { options()[BOOK2_QUIZ[0].correct].click(); });
    expect(hint()).toBeNull();
    expect(heading()!.textContent).toContain("Question 2 of 4");
  });

  it("unlocks the certificate only at 400, with its size, and focuses the congratulations", () => {
    mount();
    for (let i = 0; i < BOOK2_QUIZ.length - 1; i++) tap(BOOK2_QUIZ[i].correct);
    expect(container.querySelector('a[href="/certificate/nc-book2-certificate.pdf"]')).toBeNull();
    tap(BOOK2_QUIZ[3].correct);
    expect(heading()!.textContent).toContain("Congratulations, Young Ambassador for Christ!");
    expect(heading()!.textContent).toContain("Score: 400 / 400 points");
    expect(document.activeElement).toBe(heading());
    const link = container.querySelector('a[href="/certificate/nc-book2-certificate.pdf"]')!;
    expect(link.getAttribute("download")).toBe("Neighborhood-Chronicles-Book-2-Certificate.pdf");
    expect(link.textContent).toContain("15 MB");
    expect(Array.from(container.querySelectorAll("button")).some((b) => b.textContent === "Back")).toBe(false);
  });

  it("goes back a question, taking its points off and clearing the hint, with no Back on question 1", () => {
    mount();
    expect(Array.from(container.querySelectorAll("button")).some((b) => b.textContent === "Back")).toBe(false);
    tap(BOOK2_QUIZ[0].correct);
    tap((BOOK2_QUIZ[1].correct + 1) % 3);
    expect(hint()).not.toBeNull();
    act(() => { (Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Back") as HTMLButtonElement).click(); });
    expect(heading()!.textContent).toContain("Question 1 of 4");
    expect(container.textContent).toContain("0 / 400 points");
    expect(hint()).toBeNull();
  });

  it("renders the first question on the server, with no certificate, no long dashes, and American spelling", () => {
    const html = renderToStaticMarkup(<GraduationQuiz />);
    expect(html).toContain(BOOK2_QUIZ[0].question);
    expect(html).not.toContain("nc-book2-certificate.pdf");
    for (const dash of [0x2013, 0x2014].map((c) => String.fromCharCode(c))) expect(html).not.toContain(dash);
    expect(html.toLowerCase()).not.toContain("colour");
  });
});
