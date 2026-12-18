import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/** /graduation/book-2 (app/ .tsx tests are not collected, so it is tested from here). */

vi.mock("@/components/retail/SiteHeader", () => ({ SiteHeader: () => null }));
vi.mock("@/components/retail/SiteFooter", () => ({ SiteFooter: () => null }));

const page = await import("@/app/graduation/book-2/page");

describe("/graduation/book-2", () => {
  it("tells the parent what to do and starts the quiz", () => {
    const html = renderToStaticMarkup(page.default());
    expect(html).toContain("Graduation Quiz");
    expect(html).toContain("Parents, read each question aloud");
    expect(html).toContain("Question 1 of 4");
  });

  it("is kept out of search results", () => {
    expect(page.metadata.robots).toMatchObject({ index: false });
  });
});
