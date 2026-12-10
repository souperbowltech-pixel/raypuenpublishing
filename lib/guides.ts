import { BOOK_KIT_PRICE, PARENTS_GUIDE_BOOK2_PRICE } from "@/lib/pricing";

/**
 * One Parent's Guide per book (Ray, 10 Dec 2026). Every Guide is a download
 * from the private library, never printed, with the book's colour cover and a
 * yellow "Parent's Guide" ribbon. What a family pays depends only on the book:
 *   Book 1 (either series): free once the family brings in 2 other families;
 *   Book 2: sold on its own, because Book 2 itself is free only through the two friends;
 *   Book 3 onward: inside the book kit.
 *
 * Client pages import this file, so it must never import server code (lib/library.ts
 * uses node:crypto). Only Guides are found here and only by their own slug;
 * the old single-Guide slug "parents-guide" is honoured by findBook in
 * lib/library.ts, for codes already issued, and is never sold again.
 */

export type GuideSeries = "neighborhood" | "geezy";

export type GuideOffer =
  | { kind: "free-after-families"; families: number }
  | { kind: "paid"; price: number }
  | { kind: "in-kit"; price: number };

export interface ParentGuide {
  /** Also the library slug, and the master's name: masters/<slug>.pdf. */
  slug: string;
  series: GuideSeries;
  book: number;
  title: string;
  /** What the downloaded file is called: letters, digits, spaces, dots and hyphens only. */
  fileName: string;
  /** True only once the master PDF is in the library bucket; nothing is sold or promised before. */
  available: boolean;
}

export const FAMILIES_FOR_FREE_GUIDE = 2;

export function guideOffer(book: number): GuideOffer {
  if (!Number.isInteger(book) || book < 1) throw new Error(`guideOffer: not a book number: ${book}`);
  if (book === 1) return { kind: "free-after-families", families: FAMILIES_FOR_FREE_GUIDE };
  if (book === 2) return { kind: "paid", price: PARENTS_GUIDE_BOOK2_PRICE };
  return { kind: "in-kit", price: BOOK_KIT_PRICE };
}

/** Chronicles first: Geezy Goober is not promoted at the start (Ray, 10 Dec). */
export const PARENT_GUIDES: readonly ParentGuide[] = [
  {
    slug: "neighborhood-book-1-guide",
    series: "neighborhood",
    book: 1,
    title: "The Neighborhood Chronicles, Book 1: Parent's Guide",
    fileName: "The Neighborhood Chronicles - Book 1 - Parents Guide.pdf",
    available: false,
  },
  {
    slug: "neighborhood-book-2-guide",
    series: "neighborhood",
    book: 2,
    title: "The Neighborhood Chronicles, Book 2: Parent's Guide",
    fileName: "The Neighborhood Chronicles - Book 2 - Parents Guide.pdf",
    available: false,
  },
  {
    slug: "geezy-book-1-guide",
    series: "geezy",
    book: 1,
    title: "The Geezy Goober, Book 1: Parent's Guide",
    fileName: "The Geezy Goober - Book 1 - Parents Guide.pdf",
    available: false,
  },
];

export function findGuide(slug: unknown): ParentGuide | null {
  return PARENT_GUIDES.find((guide) => guide.slug === slug) ?? null;
}
