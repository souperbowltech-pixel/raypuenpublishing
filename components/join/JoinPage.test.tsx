import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * /join/<code> itself (app/ .tsx tests are not collected, so it is tested from
 * here): each kind of link says what it is, and the owner's contact never shows.
 */

const byCode = vi.fn();
vi.mock("@/lib/partner-store", () => ({ partnerByCode: (...a: unknown[]) => byCode(...a) }));
vi.mock("@/components/retail/SiteHeader", () => ({ SiteHeader: () => null }));
vi.mock("@/components/retail/SiteFooter", () => ({ SiteFooter: () => null }));
vi.mock("next/headers", () => ({ headers: () => new Headers({ "x-forwarded-for": "203.0.113.9" }) }));
let lookupsOk = true;
const limit = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: (...a: unknown[]) => {
    limit(...a);
    return { ok: lookupsOk, retryAfter: 60 };
  },
  clientIp: (req: Request) => req.headers.get("x-forwarded-for") ?? "127.0.0.1",
}));

const { default: JoinPage } = await import("@/app/join/[code]/page");
const render = async (code: string) => renderToStaticMarkup(await JoinPage({ params: { code } }));

beforeEach(() => {
  byCode.mockReset();
  limit.mockReset();
  lookupsOk = true;
});

describe("/join/<code>", () => {
  it("offers a Union's link to Conferences, with the form", async () => {
    byCode.mockResolvedValue({ id: "u", name: "Pacific Union", level: "union" });
    const html = await render("abcd%20efgh");
    expect(byCode).toHaveBeenCalledWith("ABCDEFGH");
    expect(html).toContain("Register your Conference under Pacific Union");
    expect(html).toContain('id="jf-name"');
    expect(limit).toHaveBeenCalledWith("join-lookup:203.0.113.9", 60, 60_000);
  });

  it("asks to try again, without asking the database, once a connection reads too many links", async () => {
    lookupsOk = false;
    const html = await render("ABCDEFGH");
    expect(byCode).not.toHaveBeenCalled();
    expect(html).toContain("Please try again in a minute");
  });

  it("treats a malformed escape in the address as not valid, not a server error", async () => {
    const html = await render("%E0%A4%A");
    expect(byCode).not.toHaveBeenCalled();
    expect(html).toContain("This link is not valid");
  });

  it("says a code that cannot be one is not valid, without asking the database", async () => {
    const html = await render("nope");
    expect(byCode).not.toHaveBeenCalled();
    expect(html).toContain("This link is not valid");
    expect(html).not.toContain("<form");
  });

  it("says an unknown code is not valid", async () => {
    byCode.mockResolvedValue("missing");
    expect(await render("ABCDEFGH")).toContain("This link is not valid");
  });

  it("explains that a church's own link is for families", async () => {
    byCode.mockResolvedValue({ id: "c", name: "Grace Church", level: "church" });
    const html = await render("ABCDEFGH");
    expect(html).toContain("This is the link of Grace Church");
    expect(html).toContain("for its families");
    expect(html).not.toContain("<form");
  });

  it("asks to try again when the database cannot be read", async () => {
    byCode.mockResolvedValue(null);
    const html = await render("ABCDEFGH");
    expect(html).toContain("Please try again in a minute");
    expect(html).not.toContain("<form");
  });
});
