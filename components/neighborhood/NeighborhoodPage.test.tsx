import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SAMPLE_ENTRIES, badgeImage, pageImage } from "@/lib/neighborhood";
import { formatCurrency } from "@/lib/pricing";
import { PRINTED_BOOKS } from "@/lib/checkout";

// next/image needs the Next runtime; only the markup it produces matters here.
vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) => <span role="img" aria-label={alt} data-src={src} />,
}));

const page = await import("@/app/neighborhood/page");
const html = renderToStaticMarkup(<page.default />);

describe("/neighborhood", () => {
  it("plays both videos on the page, without YouTube's tracking cookie", () => {
    const frames = html.match(/<iframe[^>]*>/g) ?? [];
    expect(frames).toHaveLength(2);
    for (const frame of frames) expect(frame).toContain('src="https://www.youtube-nocookie.com/embed/');
  });

  it("names every video frame for screen readers, and has one main heading", () => {
    for (const frame of html.match(/<iframe[^>]*>/g) ?? []) expect(frame).toMatch(/title="[^"]+"/);
    expect(html.match(/<h1/g)).toHaveLength(1);
  });

  it("shows each sample page with its badge and its Parent's Guide entry", () => {
    for (const entry of SAMPLE_ENTRIES) {
      for (const line of entry.quatrain) expect(html).toContain(line.replace(/'/g, "&#x27;"));
      expect(html).toContain(`data-src="${pageImage(entry)}"`);
      expect(html).toContain(`data-src="${badgeImage(entry)}"`);
      expect(html).toContain(entry.trait);
      expect(html).toContain(entry.scripture.reference);
    }
  });

  it("ends in the request form, which the hero button jumps to", () => {
    expect(html).toContain('href="#request"');
    expect(html).toContain('id="request"');
    expect(html).toMatch(/<form/);
    for (const id of ["sr-name", "sr-role", "sr-school", "sr-location", "sr-email", "sr-phone", "sr-copies", "sr-message"]) {
      expect(html).toContain(`id="${id}"`);
    }
  });

  it("stays out of search results and carries its own link preview for the email", () => {
    expect(page.metadata.robots).toEqual({ index: false, follow: false });
    const og = page.metadata.openGraph as { images: { url: string }[] };
    expect(og.images[0].url).toBe("/neighborhood/og.jpg");
  });

  it("takes reservations in its own order box while payments are in test mode", () => {
    // No live Stripe key in tests, so the page is in test mode: parents reserve, nobody is charged.
    expect(html).toContain('href="#order"');
    expect(html).toContain('id="order"');
    expect(html).toContain('id="order-email"');
    expect(html).toContain("Reserve my copy");
    expect(html).not.toContain('id="order-qty"');
    expect(html).toContain(formatCurrency(PRINTED_BOOKS["neighborhood-book-1"].unitAmountCents / 100));
  });

  it("sells this book from the same box once the live Stripe key is in place", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_example");
    try {
      const live = renderToStaticMarkup(<page.default />);
      expect(live).toContain('id="order-qty"');
      expect(live).not.toContain("Reserve my copy");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("sells The Neighborhood Chronicles from that box, never Geezy Goober", () => {
    const box = html.slice(html.indexOf('id="order"'));
    expect(box).not.toContain("Free coloring fun");
    expect(html).toContain("The Neighborhood Chronicles, Book 1: David and Goliath, printed and sent to your home.");
  });
});
