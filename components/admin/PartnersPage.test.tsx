import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Partner } from "@/lib/partners";

/**
 * /admin/partners itself (app/ .tsx tests are not collected, so it is tested
 * from here): no record is read without the admin cookie, and each state of
 * the page says what it is.
 */

let signedIn = false;
const listPartners = vi.fn();
const partnerLine = vi.fn();
const searchPartners = vi.fn();

vi.mock("next/headers", () => ({ cookies: () => ({ get: () => ({ value: "cookie" }) }) }));
vi.mock("@/lib/admin-auth", () => ({ ADMIN_COOKIE: "admin", adminConfigured: () => true, isAdminCookie: () => signedIn }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/partner-store", () => ({
  listPartners: (...a: unknown[]) => listPartners(...a),
  partnerLine: (...a: unknown[]) => partnerLine(...a),
  searchPartners: (...a: unknown[]) => searchPartners(...a),
}));

const { default: PartnersPage } = await import("@/app/admin/partners/page");
const render = async (searchParams: { in?: string; after?: string; q?: string } = {}) => renderToStaticMarkup(await PartnersPage({ searchParams }));

const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
const partner = (i: number, over: Partial<Partner> = {}): Partner => ({
  id: id(i), name: `Body ${i}`, level: "church", parentId: null, countries: [], contactName: null,
  contactEmail: `pastor${i}@church.example`, createdAt: "2026-12-14T10:00:00.000Z", childCount: 0,
  code: `CHURCH${"23456789"[i % 8]}${"23456789"[(i >> 3) % 8]}`, status: "confirmed", ...over,
});

beforeEach(() => {
  signedIn = true;
  listPartners.mockReset().mockResolvedValue({ rows: [partner(1)], next: null });
  partnerLine.mockReset().mockResolvedValue([]);
  searchPartners.mockReset().mockResolvedValue([]);
});

describe("/admin/partners", () => {
  it("reads nothing and shows no contact without the admin cookie", async () => {
    signedIn = false;
    const html = await render({ q: "grace" });
    expect(listPartners).not.toHaveBeenCalled();
    expect(searchPartners).not.toHaveBeenCalled();
    expect(html).not.toContain("church.example");
    expect(html).toContain('href="/admin"');
  });

  it("opens on the top of the network, marked in the admin menu", async () => {
    const html = await render();
    expect(listPartners).toHaveBeenCalledWith(null, undefined);
    expect(partnerLine).not.toHaveBeenCalled();
    expect(html).toContain("Top of the network");
    expect(html).toMatch(/aria-current="page"[^>]*>Church network/);
    expect(html).toContain(`href="/admin/partners?in=${id(1)}"`);
  });

  it("opens one body with the line above it, and lists what sits under it", async () => {
    const gc = partner(900, { name: "General Conference", level: "general_conference" });
    const nad = partner(1, { name: "North American Division", level: "division", parentId: id(900), countries: ["US", "CA"] });
    partnerLine.mockResolvedValue([gc, nad]);
    listPartners.mockResolvedValue({ rows: [partner(2, { name: "Pacific Union", level: "union", parentId: id(1) })], next: `pacific union|${id(2)}` });
    const html = await render({ in: id(1).toUpperCase() });
    expect(partnerLine).toHaveBeenCalledWith(id(1));
    expect(listPartners).toHaveBeenCalledWith(id(1), undefined);
    expect(html).toContain("Unions under North American Division");
    expect(html).toContain(`href="/admin/partners?in=${id(900)}"`);
    expect(html).toMatch(/aria-current="page"[^>]*>North American Division/);
    expect(html).toContain(`href="/admin/partners?in=${id(1)}&amp;after=${encodeURIComponent(`pacific union|${id(2)}`)}"`);
  });

  it("passes a valid cursor on, ignores a broken one, and offers the way back", async () => {
    const cursor = `body 9|${id(9)}`;
    const html = await render({ after: cursor });
    expect(listPartners).toHaveBeenCalledWith(null, cursor);
    expect(html).toContain("Back to the start");
    await render({ after: "broken" });
    expect(listPartners).toHaveBeenLastCalledWith(null, undefined);
  });

  it("ignores an id that is not one, and says so when a record is gone", async () => {
    await render({ in: "../etc" });
    expect(partnerLine).not.toHaveBeenCalled();
    const html = await render({ in: id(5) });
    expect(html).toContain("That record no longer exists");
    expect(listPartners).toHaveBeenLastCalledWith(null, undefined);
  });

  it("says plainly when the network cannot be read, instead of looking empty", async () => {
    partnerLine.mockResolvedValue(null);
    const html = await render({ in: id(5) });
    expect(listPartners).not.toHaveBeenCalled();
    expect(html).toContain("cannot be read right now");
    // Inside a Conference that failed to load, an add form would put a new body at the top by mistake.
    expect(html).not.toContain("partner-add");
    expect(html).not.toContain("Top of the network");
  });

  it("lists search answers as links, and says when nothing matches or the search fails", async () => {
    searchPartners.mockResolvedValue([{ id: id(3), name: "Grace Church", level: "church" }]);
    let html = await render({ q: "  grace " });
    expect(searchPartners).toHaveBeenCalledWith("grace");
    expect(html).toContain(`href="/admin/partners?in=${id(3)}"`);
    expect(html).toContain("Grace Church (Church or school)");
    searchPartners.mockResolvedValue([]);
    html = await render({ q: "zzz" });
    expect(html).toContain("Nothing matches");
    searchPartners.mockResolvedValue(null);
    html = await render({ q: "zzz" });
    expect(html).toContain("The search did not work");
  });
});
