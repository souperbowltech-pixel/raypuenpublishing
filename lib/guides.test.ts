import { describe, it, expect } from "vitest";
import { FAMILIES_FOR_FREE_GUIDE, PARENT_GUIDES, findGuide, guideOffer } from "@/lib/guides";
import { BOOK_KIT_PRICE, PARENTS_GUIDE_BOOK2_PRICE } from "@/lib/pricing";
import { findBook } from "@/lib/library";

describe("one Parent's Guide per book", () => {
  it("uses Ray's 10 Dec prices", () => {
    expect(PARENTS_GUIDE_BOOK2_PRICE).toBe(19.95);
    expect(BOOK_KIT_PRICE).toBe(29.95);
    expect(FAMILIES_FOR_FREE_GUIDE).toBe(2);
  });

  it("gives Book 1 free after 2 families, sells Book 2, and puts Book 3 onward in the kit", () => {
    expect(guideOffer(1)).toEqual({ kind: "free-after-families", families: 2 });
    expect(guideOffer(2)).toEqual({ kind: "paid", price: 19.95 });
    expect(guideOffer(3)).toEqual({ kind: "in-kit", price: 29.95 });
    expect(guideOffer(48)).toEqual({ kind: "in-kit", price: 29.95 });
  });

  it.each([0, -1, 1.5, NaN, Infinity])("refuses %s as a book number", (book) => {
    expect(() => guideOffer(book)).toThrow(/not a book number/);
  });

  it("has one Guide per series and book, each with its own library file", () => {
    expect(new Set(PARENT_GUIDES.map((g) => g.slug)).size).toBe(PARENT_GUIDES.length);
    expect(new Set(PARENT_GUIDES.map((g) => `${g.series}-${g.book}`)).size).toBe(PARENT_GUIDES.length);
    for (const guide of PARENT_GUIDES) {
      const book = findBook(guide.slug);
      expect(book?.masterPath).toBe(`masters/${guide.slug}.pdf`);
      expect(book?.title).toBe(guide.title);
      expect(guide.fileName).toMatch(/^[A-Za-z0-9 .-]+\.pdf$/);
    }
  });

  it("lists the Chronicles before Geezy Goober, which is not promoted at the start", () => {
    const series = PARENT_GUIDES.map((g) => g.series);
    expect(series.lastIndexOf("neighborhood")).toBeLessThan(series.indexOf("geezy"));
  });

  it("offers nothing for sale until its master is uploaded", () => {
    for (const guide of PARENT_GUIDES) expect(guide.available).toBe(false);
  });

  it("finds a Guide only by its own slug", () => {
    expect(findGuide("neighborhood-book-2-guide")?.book).toBe(2);
    for (const bad of ["parents-guide", "neighborhood-book-1", "__proto__", "toString", 2, null, undefined]) {
      expect(findGuide(bad)).toBeNull();
    }
  });

  it("keeps codes issued under the old single-Guide slug working, and nothing else", () => {
    expect(findBook("parents-guide")?.slug).toBe("geezy-book-1-guide");
    for (const bad of ["__proto__", "constructor", "hasOwnProperty", "valueOf", "PARENTS-GUIDE", " parents-guide", new String("parents-guide")]) {
      expect(findBook(bad)).toBeNull();
    }
  });

  it("gives every Guide a slug that is safe as a storage path and fits the database", () => {
    for (const guide of PARENT_GUIDES) expect(guide.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    for (const guide of PARENT_GUIDES) expect(guide.slug.length).toBeLessThanOrEqual(60);
  });
});
