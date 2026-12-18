import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/** /join/s/<code> (app/ .tsx tests are not collected, so it is tested from here). */

const sharerCode = vi.fn();
vi.mock("@/lib/sharer-store", () => ({ sharerByCode: (...a: unknown[]) => sharerCode(...a) }));
vi.mock("@/components/retail/SiteHeader", () => ({ SiteHeader: () => null }));
vi.mock("@/components/retail/SiteFooter", () => ({ SiteFooter: () => null }));
vi.mock("next/headers", () => ({ headers: () => new Headers({ "x-forwarded-for": "203.0.113.9" }) }));
let lookupsOk = true;
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: () => ({ ok: lookupsOk, retryAfter: 60 }),
  clientIp: (req: Request) => req.headers.get("x-forwarded-for") ?? "127.0.0.1",
}));

const { default: Page } = await import("@/app/join/s/[code]/page");
const render = async (code: string) => renderToStaticMarkup(await Page({ params: { code } }));

beforeEach(() => {
  sharerCode.mockReset().mockResolvedValue({ id: "s1", code: "SHARE234", name: "Ana", email: "ana@example.com", churchId: null, churchName: null, confirmed: true, createdAt: "x" });
  lookupsOk = true;
});

describe("/join/s/<code>", () => {
  it("offers a church the form, brought in by the sharer, without the sharer's email", async () => {
    const html = await render("share234");
    expect(sharerCode).toHaveBeenCalledWith("SHARE234");
    expect(html).toContain("Register your church, brought in by Ana");
    expect(html).toContain('id="jf-name"');
    expect(html).not.toContain("ana@example.com");
  });

  it("says a link is not valid for an unknown sharer or a code that cannot be one", async () => {
    sharerCode.mockResolvedValueOnce("missing");
    expect(await render("SHARE234")).toContain("This link is not valid");
    expect(await render("nope")).toContain("This link is not valid");
  });

  it("asks to try again when busy or the database cannot be read", async () => {
    lookupsOk = false;
    expect(await render("SHARE234")).toContain("Please try again in a minute");
    lookupsOk = true;
    sharerCode.mockResolvedValueOnce(null);
    expect(await render("SHARE234")).toContain("Please try again in a minute");
  });
});
