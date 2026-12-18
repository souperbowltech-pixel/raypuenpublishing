import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/** /admin/statements (app/ .tsx tests are not collected, so it is tested from here). */

let signedIn = true;
vi.mock("next/headers", () => ({ cookies: () => ({ get: () => ({ value: "x" }) }) }));
vi.mock("@/lib/campaign-admin", () => ({ campaignAdminSignedIn: async () => signedIn }));
const statement = vi.fn();
vi.mock("@/lib/statement-store", () => ({ creditStatement: (...a: unknown[]) => statement(...a) }));

const { default: Page } = await import("@/app/admin/statements/page");
const render = async (month?: string) => renderToStaticMarkup(await Page({ searchParams: { month } }));

beforeEach(() => {
  signedIn = true;
  statement.mockReset().mockResolvedValue([
    { kind: "church", partnerId: "c1", sharerId: null, name: "Grace Church", email: "office@grace.example", orders: 2, books: 3, owedCents: 750, unpricedBooks: 1 },
    { kind: "sharer", partnerId: null, sharerId: "s1", name: null, email: null, orders: 1, books: 1, owedCents: 0, unpricedBooks: 1 },
  ]);
});

describe("/admin/statements", () => {
  it("lists each earner with what is owed, the total, the CSV and the refund note", async () => {
    const html = await render("2026-11");
    expect(html).toContain("Statement for November 2026");
    expect(html).toContain("Total owed: $7.50 to 2 earners");
    expect(html).toContain("Grace Church");
    expect(html).toContain("2 orders, 3 books, 1 with no amount yet");
    expect(html).toContain("Removed sharer");
    expect(html).toContain('href="/api/admin/statements?month=2026-11"');
    expect(html).toContain("Amounts are before refunds");
    expect(html).toContain('href="/admin/statements?month=2026-10"');
  });

  it("marks the running month as so far, without a next month, and hides the previous link at the first month", async () => {
    const html = await render();
    expect(html).toContain("(so far)");
    expect(html).toContain("Total owed so far");
    expect(html).not.toContain("Next month");
    expect(await render("2026-11")).toContain("Next month");
    expect(await render("2026-01")).not.toContain("Previous month");
  });

  it("says plainly when nothing was credited, or the statement cannot be read", async () => {
    statement.mockResolvedValueOnce([]);
    expect(await render("2026-11")).toContain("No sale was credited to anyone this month.");
    statement.mockResolvedValueOnce(null);
    expect(await render("2026-11")).toContain("The statement cannot be read right now");
  });

  it("asks for sign in and reads nothing when not signed in", async () => {
    signedIn = false;
    expect(await render()).toContain("Please sign in");
    expect(statement).not.toHaveBeenCalled();
  });
});
