// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SharesPanel } from "@/components/admin/SharesPanel";

/** Ray's shares on /admin/partners, against a stubbed admin route. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

let container: HTMLDivElement;
let root: Root;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const rates = { church: 250, conference: 50, union: 10, top: 10, sharer: null };

function mount(props: React.ComponentProps<typeof SharesPanel>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<SharesPanel {...props} />));
}
const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
const submit = () => act(async () => { container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });

beforeEach(() => refresh.mockReset());
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("SharesPanel", () => {
  it("shows Ray's rates in dollars, an empty sharer rate as not set, and saves them", async () => {
    const fetchMock = vi.fn(async () => json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    mount({ rates, credits: [] });
    expect((container.querySelector("#rate-church") as HTMLInputElement).value).toBe("2.50");
    expect((container.querySelector("#rate-sharer") as HTMLInputElement).value).toBe("");
    const sharer = container.querySelector("#rate-sharer") as HTMLInputElement;
    act(() => { setter.call(sharer, "1.00"); sharer.dispatchEvent(new Event("input", { bubbles: true })); });
    await submit();
    expect(JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({
      action: "rates", rates: { church: "2.50", conference: "0.50", union: "0.10", top: "0.10", sharer: "1.00" },
    });
    expect(container.querySelector('[role="status"]')!.textContent).toContain("past sales keep theirs");
    expect(refresh).toHaveBeenCalled();
  });

  it("shows the server's message when a rate is refused", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Please enter each rate in dollars", field: "church" }, 400)));
    mount({ rates, credits: [] });
    await submit();
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("in dollars");
  });

  it("lists credited sales, and says so plainly when there are none or they cannot be read", () => {
    mount({ rates, credits: [
      { id: "1", createdAt: "2026-12-18T10:00:00Z", role: "church", who: "Grace Church", copies: 2, amountCents: 500, saleNumber: null },
      { id: "2", createdAt: "2026-12-18T10:00:00Z", role: "sharer", who: "Ana", copies: 1, amountCents: null, saleNumber: 1 },
    ] });
    expect(container.textContent).toContain("Grace Church, Church or school, 2 books, $5.00, 2026-12-18");
    expect(container.textContent).toContain("Ana, Sharer, 1 book, sale 1, no amount");
    act(() => root.unmount());
    container.remove();
    mount({ rates: null, credits: null });
    expect(container.textContent).toContain("The rates cannot be read right now");
    expect(container.textContent).toContain("cannot be read right now");
  });
});
