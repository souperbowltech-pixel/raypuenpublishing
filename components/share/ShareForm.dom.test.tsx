// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ShareForm } from "@/components/share/ShareForm";

/** The form on /share against a stubbed /api/share. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function mount() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<ShareForm />));
}
const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
function type(id: string, value: string) {
  const input = container.querySelector(`#${id}`) as HTMLInputElement;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const submit = () => act(async () => {
  container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("ShareForm", () => {
  it("sends the name, email and empty honeypot, then points to the inbox", async () => {
    const fetchMock = vi.fn(async () => json({ success: true, message: "Check your inbox: we have sent you your own link and handbill." }));
    vi.stubGlobal("fetch", fetchMock);
    mount();
    type("sf-name", "Ana");
    type("sf-email", "ana@example.com");
    await submit();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/share");
    expect(JSON.parse(String(init.body))).toEqual({ name: "Ana", email: "ana@example.com", website: "" });
    expect(container.querySelector('[role="status"]')!.textContent).toContain("Check your inbox");
  });

  it("asks for a missing field without sending, and shows the server's message under its field", async () => {
    const fetchMock = vi.fn(async () => json({ error: "Please enter a valid email address.", field: "email" }, 400));
    vi.stubGlobal("fetch", fetchMock);
    mount();
    await submit();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.querySelector("#sf-name-error")!.textContent).toContain("Please enter your name");
    type("sf-name", "Ana");
    type("sf-email", "nope");
    await submit();
    expect(container.querySelector("#sf-email-error")!.textContent).toContain("valid email");
  });

  it("sends once however fast it is pressed twice", async () => {
    let finish: (r: Response) => void = () => {};
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    mount();
    type("sf-name", "Ana");
    type("sf-email", "ana@example.com");
    await act(async () => {
      const form = container.querySelector("form")!;
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => { finish(json({ success: true, message: "Check your inbox." })); });
  });

  it("says so when the server cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    mount();
    type("sf-name", "Ana");
    type("sf-email", "ana@example.com");
    await submit();
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("could not reach the server");
  });
});
