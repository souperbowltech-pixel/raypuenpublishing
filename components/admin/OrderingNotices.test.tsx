import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { OrderingNotices } from "@/components/admin/OrderingNotices";
import { orderingNoticeText } from "@/lib/ordering-notice";
import type { OrderingProblem, OrderingSummary } from "@/lib/ordering-notice-store";

const preview = orderingNoticeText({ firstName: "Jane", books: { "neighborhood-book-1": 1 } });
const counts = (over: Partial<OrderingSummary> = {}): OrderingSummary => ({ waiting: 4, sent: 0, failed: 0, unknown: 0, ...over });
const render = (testMode: boolean, initial: OrderingSummary | null, problems: OrderingProblem[] | null = []) =>
  renderToStaticMarkup(<OrderingNotices testMode={testMode} initial={initial} problems={problems} preview={preview} />);
const buttons = (html: string) => html.match(/<button[^>]*>/g) ?? [];

describe("the ordering-is-open section on /admin", () => {
  it("is switched off, and says why, while payments are in test mode", () => {
    const html = render(true, counts());
    expect(html).toContain("Payments are still in test mode, so this is switched off.");
    expect(buttons(html)).toHaveLength(2);
    for (const button of buttons(html)) expect(button).toContain("disabled");
  });

  it("shows the four counts and lets a live shop prepare and send", () => {
    const html = render(false, counts({ sent: 10, failed: 1, unknown: 2 }));
    expect(html).toMatch(/Waiting<\/dt><dd[^>]*>4</);
    expect(html).toMatch(/Sent<\/dt><dd[^>]*>10</);
    expect(html).toMatch(/Gave up<\/dt><dd[^>]*>1</);
    expect(html).toMatch(/Unknown<\/dt><dd[^>]*>2</);
    for (const button of buttons(html)) expect(button).not.toContain("disabled");
  });

  it("cannot send when nobody is waiting", () => {
    const send = buttons(render(false, counts({ waiting: 0, sent: 3 }))).find((b) => b.includes("btn-primary"));
    expect(send).toContain("disabled");
  });

  it("says plainly when the list cannot be read, and offers nothing to press", () => {
    const html = render(false, null, null);
    expect(html).toContain("The email list cannot be read.");
    for (const button of buttons(html)) expect(button).toContain("disabled");
  });

  it("lists the addresses that need Ray by hand, telling unknown apart from gave up", () => {
    const html = render(false, counts(), [
      { email: "a@example.com", reason: "rejected", attempts: 5 },
      { email: "b@example.com", reason: "in-flight", attempts: 1 },
    ]);
    expect(html).toContain("These need you by hand.");
    expect(html).toContain("a@example.com: gave up (rejected)");
    expect(html).toContain("b@example.com: unknown");
  });

  it("shows no problem box when there are none", () => {
    expect(render(false, counts())).not.toContain("These need you by hand.");
  });

  it("shows the exact email parents receive", () => {
    const html = render(true, counts({ waiting: 0 }));
    expect(html).toContain(`Subject: ${preview.subject}`);
    expect(html).toContain("Reserving did not charge you anything");
  });
});
