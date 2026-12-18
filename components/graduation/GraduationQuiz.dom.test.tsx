// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { GraduationQuiz } from "@/components/graduation/GraduationQuiz";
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
const tap = (i: number) => act(() => { options()[i].click(); });

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("GraduationQuiz", () => {
  it("shows Ray's hint on a wrong answer, then moves on when the child finds the right one", () => {
    mount();
    expect(container.textContent).toContain("Question 1 of 4");
    tap(1);
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(BOOK2_QUIZ[0].hint);
    expect(container.textContent).toContain("0 / 400 points");
    tap(0);
    expect(container.textContent).toContain("Question 2 of 4");
    expect(container.textContent).toContain("100 / 400 points");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("unlocks the certificate only at 400, with the download", () => {
    mount();
    for (let i = 0; i < BOOK2_QUIZ.length - 1; i++) tap(BOOK2_QUIZ[i].correct);
    expect(container.querySelector('a[href="/certificate/nc-book2-certificate.pdf"]')).toBeNull();
    tap(BOOK2_QUIZ[3].correct);
    expect(container.textContent).toContain("Congratulations, Young Ambassador for Christ!");
    expect(container.textContent).toContain("Score: 400 / 400 points");
    const link = container.querySelector('a[href="/certificate/nc-book2-certificate.pdf"]')!;
    expect(link.getAttribute("download")).toBe("Neighborhood-Chronicles-Book-2-Certificate.pdf");
  });

  it("goes back a question, taking its points off", () => {
    mount();
    tap(BOOK2_QUIZ[0].correct);
    act(() => { (Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Back") as HTMLButtonElement).click(); });
    expect(container.textContent).toContain("Question 1 of 4");
    expect(container.textContent).toContain("0 / 400 points");
  });

  it("renders the first question on the server, with no certificate", () => {
    const html = renderToStaticMarkup(<GraduationQuiz />);
    expect(html).toContain(BOOK2_QUIZ[0].question);
    expect(html).not.toContain("nc-book2-certificate.pdf");
  });
});
