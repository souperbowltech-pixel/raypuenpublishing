// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ShareConfirm } from "@/components/share/ShareConfirm";

/** The button on /share/confirm/<token>, against a stubbed /api/share/confirm. */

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
  act(() => root.render(<ShareConfirm token={TOKEN} />));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("ShareConfirm", () => {
  it("confirms once however fast it is pressed, then shows the link to copy and the handbills", async () => {
    let finish: (r: Response) => void = () => {};
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    mount();
    const button = container.querySelector("button")!;
    await act(async () => { button.click(); button.click(); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({ token: TOKEN });
    await act(async () => {
      finish(json({ success: true, name: "Ana", link: "https://puenpublishing.com/s/SHARE234", handbills: [{ label: "Colour", href: "https://puenpublishing.com/api/handbill/s/SHARE234?layout=single&ink=color" }] }));
    });
    expect(container.textContent).toContain("Thank you, Ana.");
    expect(container.textContent).toContain("https://puenpublishing.com/s/SHARE234");
    expect(container.querySelector('a[href$="ink=color"]')!.textContent).toBe("Colour");
    await act(async () => { Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Copy link")!.click(); });
    expect(writeText).toHaveBeenCalledWith("https://puenpublishing.com/s/SHARE234");
  });

  it("shows the server's message and drops the button for a used link", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "This link was already used or is no longer valid." }, 404)));
    mount();
    await act(async () => { container.querySelector("button")!.click(); });
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("already used");
    expect(container.querySelector("button")).toBeNull();
  });

  it("keeps the button after an outage or a lost connection", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    mount();
    await act(async () => { container.querySelector("button")!.click(); });
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("could not reach the server");
    expect(container.querySelector("button")).not.toBeNull();
  });
});
