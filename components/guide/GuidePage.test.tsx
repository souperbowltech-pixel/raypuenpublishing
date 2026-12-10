import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ParentsGuidePage from "@/app/guide/page";
import { GuideCard } from "@/components/guide/GuideCard";
import { PARENT_GUIDES, findGuide } from "@/lib/guides";

const noop = () => {};
const card = (slug: string, available: boolean, loading = false) =>
  renderToStaticMarkup(<GuideCard guide={{ ...findGuide(slug)!, available }} loading={loading} disabled={loading} onBuy={noop} />);

describe("the Guide page shows one Guide per book", () => {
  const html = renderToStaticMarkup(<ParentsGuidePage />);

  it("lists every Guide, Chronicles first, under its series", () => {
    for (const guide of PARENT_GUIDES) expect(html).toContain(guide.title.replace("'", "&#x27;"));
    expect(html.indexOf("The Neighborhood Chronicles</h2>")).toBeGreaterThan(-1);
    expect(html.indexOf("The Neighborhood Chronicles</h2>")).toBeLessThan(html.indexOf("The Adventures of Geezy Goober</h2>"));
  });

  it("states Ray's three rules in plain words", () => {
    expect(html).toContain("free when 2 other families join through you (opening soon)");
    expect(html).toContain("$19.95");
    expect(html).toContain("included in the $29.95 book kit (opens with Book 3)");
  });

  it("sells nothing and promises no download while no Guide file is uploaded", () => {
    expect(html).not.toContain("Buy the Guide");
    expect(html.match(/Coming soon/g)).toHaveLength(PARENT_GUIDES.length);
    expect(html).not.toMatch(/29\.97|Instant|Master Manual/);
  });

  it("does not mention Geezy Goober inside the Chronicles section", () => {
    const start = html.indexOf("The Neighborhood Chronicles</h2>");
    const end = html.indexOf("The Adventures of Geezy Goober</h2>");
    expect(html.slice(start, end)).not.toMatch(/Geezy/);
  });
});

describe("GuideCard", () => {
  it("offers to buy a Book 2 Guide only once its file is available", () => {
    expect(card("neighborhood-book-2-guide", false)).not.toContain("<button");
    const open = card("neighborhood-book-2-guide", true);
    expect(open).toContain("Buy the Guide ($19.95)");
    expect(open).not.toContain("Coming soon");
  });

  it("never shows a buy button for a Book 1 Guide, even when available", () => {
    const html = card("neighborhood-book-1-guide", true);
    expect(html).not.toContain("<button");
    expect(html).toContain("other families join through you");
  });

  it("shows a spinner and disables the button while its checkout starts", () => {
    const html = card("neighborhood-book-2-guide", true, true);
    expect(html).toContain("Connecting to Checkout");
    expect(html).toMatch(/<button[^>]*disabled/);
  });
});
