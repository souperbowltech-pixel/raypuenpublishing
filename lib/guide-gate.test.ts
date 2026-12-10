import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * A Parent's Guide may not be sold until it can be delivered.
 *
 * Each Guide carries its own `available` flag (lib/guides.ts), true only once
 * its file is in the library. These tests keep the checkout shut on that flag,
 * in the route itself, before Stripe is ever reached.
 * The page and the route are rendered and called in
 * components/guide/GuidePage.test.tsx and app/api/checkout/guide/route.test.ts.
 */

const repoRoot = path.resolve(__dirname, "..");
const read = (p: string) => fs.readFileSync(path.join(repoRoot, p), "utf8");

describe("a Parent's Guide is closed until it can be delivered", () => {
  it("the checkout route checks the Guide, its offer and its file before it calls Stripe", () => {
    const route = read("app/api/checkout/guide/route.ts");
    const stripeCall = route.indexOf("stripe.checkout.sessions.create");
    for (const guard of ["if (!guide)", 'offer.kind !== "paid"', "if (!guide.available)"]) {
      expect(route).toContain(guard);
      expect(route.indexOf(guard)).toBeLessThan(stripeCall);
    }
  });

  it("the old single $29.97 Guide is gone from the page and the route", () => {
    for (const file of ["app/guide/page.tsx", "app/api/checkout/guide/route.ts"]) {
      const source = read(file);
      expect(source).not.toContain("29.97");
      expect(source).not.toContain("PARENTS_GUIDE_DIGITAL");
      expect(source).not.toContain("Master Manual");
    }
  });

  it("the $10 Patrol bundle is untouched until Ray decides on it", () => {
    const page = read("app/guide/page.tsx");
    expect(page).toContain('handleCheckout("patrol")');
    expect(page).toContain("Join Chief Scout Patrol");
  });
});
