import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { hashConfirmToken } from "@/lib/partner-confirm";

/**
 * /confirm/<token> itself (app/ .tsx tests are not collected, so it is tested
 * from here): opening it only asks, and a bad or used token says so plainly.
 */

const pending = vi.fn();
vi.mock("@/lib/partner-store", () => ({ pendingByToken: (...a: unknown[]) => pending(...a) }));
vi.mock("@/components/retail/SiteHeader", () => ({ SiteHeader: () => null }));
vi.mock("@/components/retail/SiteFooter", () => ({ SiteFooter: () => null }));
vi.mock("next/headers", () => ({ headers: () => new Headers({ "x-forwarded-for": "203.0.113.9" }) }));
let allowed = true;
const limit = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: (...a: unknown[]) => {
    limit(...a);
    return { ok: allowed, retryAfter: 60 };
  },
  clientIp: (req: Request) => req.headers.get("x-forwarded-for") ?? "127.0.0.1",
}));

const { default: ConfirmPage } = await import("@/app/confirm/[token]/page");
const render = async (token: string) => renderToStaticMarkup(await ConfirmPage({ params: { token } }));
const TOKEN = `CF-${"b".repeat(43)}`;

beforeEach(() => {
  pending.mockReset();
  limit.mockReset();
  allowed = true;
});

describe("/confirm/<token>", () => {
  it("asks the body above about the pending sign up, with a button and nothing confirmed yet", async () => {
    pending.mockResolvedValue({ name: "Grace Church", level: "church", parentName: "Southern California Conference" });
    const html = await render(TOKEN);
    expect(pending).toHaveBeenCalledWith(hashConfirmToken(TOKEN));
    expect(html).toContain("Confirm Grace Church as a Church or school under Southern California Conference?");
    expect(html).toContain("<button");
    expect(limit).toHaveBeenCalledWith("confirm:203.0.113.9", 20, 60_000);
  });

  it("leaves out the place when the body above is gone", async () => {
    pending.mockResolvedValue({ name: "Grace Church", level: "church", parentName: null });
    expect(await render(TOKEN)).toContain("Confirm Grace Church as a Church or school?");
  });

  it("says a used, expired or unknown token needs nothing more", async () => {
    pending.mockResolvedValue("missing");
    const html = await render(TOKEN);
    expect(html).toContain("already used or is no longer valid");
    expect(html).not.toContain("<button");
  });

  it("treats a token that cannot be one, and a malformed escape, as not valid without asking the database", async () => {
    for (const raw of ["nope", "%E0%A4%A"]) {
      expect(await render(raw)).toContain("already used or is no longer valid");
    }
    expect(pending).not.toHaveBeenCalled();
    expect(limit).not.toHaveBeenCalled();
  });

  it("asks to try again when too many are read or the database cannot be reached", async () => {
    allowed = false;
    expect(await render(TOKEN)).toContain("Please try again in a minute");
    expect(pending).not.toHaveBeenCalled();
    allowed = true;
    pending.mockResolvedValue(null);
    expect(await render(TOKEN)).toContain("Please try again in a minute");
  });
});
