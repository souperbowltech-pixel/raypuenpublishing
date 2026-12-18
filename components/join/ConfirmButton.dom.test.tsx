// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ConfirmButton } from "@/components/join/ConfirmButton";

/** The Confirm button on /confirm/<token>, against a stubbed /api/confirm. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const TOKEN = `CF-${"c".repeat(43)}`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function mount() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<ConfirmButton token={TOKEN} name="Grace Church" />));
}
const button = () => container.querySelector("button")!;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ConfirmButton", () => {
  it("posts the token once however fast it is clicked, then says it is confirmed", async () => {
    let finish: (r: Response) => void = () => {};
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    mount();
    await act(async () => { button().click(); button().click(); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/confirm");
    expect(JSON.parse(String(init.body))).toEqual({ token: TOKEN });
    await act(async () => { finish(json({ success: true })); });
    expect(container.textContent).toContain("Grace Church is confirmed.");
  });

  it("shows the server's message when the link is no longer valid, and drops the button", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "This confirm link was already used or is no longer valid." }, 404)));
    mount();
    await act(async () => { button().click(); });
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("already used");
    expect(container.querySelector("button")).toBeNull();
  });

  it("keeps the button for another try when the server is briefly unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "This could not be confirmed right now." }, 503)));
    mount();
    await act(async () => { button().click(); });
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("right now");
    expect(button().disabled).toBe(false);
  });

  it("says it may already be confirmed when the answer takes too long", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new DOMException("timed out", "TimeoutError"); }));
    mount();
    await act(async () => { button().click(); });
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("may already be confirmed");
  });

  it("says so when the server cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    mount();
    await act(async () => { button().click(); });
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("could not reach the server");
  });
});
