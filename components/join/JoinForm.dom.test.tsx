// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { JoinForm } from "@/components/join/JoinForm";
import type { PartnerLevel } from "@/lib/partner-levels";

/**
 * The sign up form on /join/<code>, driven in a browser-like DOM against a
 * stubbed /api/join. The route's own rules are in app/api/join/route.test.ts.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function mount(level: PartnerLevel = "church") {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<JoinForm code="ABCDEFGH" level={level} />));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
function type(id: string, value: string) {
  const input = container.querySelector(`#${id}`) as HTMLInputElement;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function fill() {
  type("jf-name", "Grace Church");
  type("jf-contactName", "Pastor John");
  type("jf-contactEmail", "pastor.john@church.example");
}
const submit = () =>
  act(async () => {
    container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

describe("JoinForm", () => {
  it("sends the fields, the code and the empty honeypot, then shows the new link to copy", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(json({
      success: true, name: "Grace Church", level: "church", link: "https://puenpublishing.com/c/NEWCODE2",
      handbill: "https://puenpublishing.com/api/handbill/NEWCODE2?layout=single&ink=color",
    })));
    vi.stubGlobal("fetch", fetchMock);
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    mount();
    fill();
    await submit();

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/join");
    expect(JSON.parse(String(init.body))).toEqual({
      name: "Grace Church", countries: "", contactName: "Pastor John", contactEmail: "pastor.john@church.example",
      code: "ABCDEFGH", website: "",
    });
    const status = container.querySelector('[role="status"]')!;
    expect(status.textContent).toContain("Grace Church is registered.");
    expect(status.textContent).toContain("https://puenpublishing.com/c/NEWCODE2");
    // A church is told its link is for families, and gets its handbill.
    expect(status.textContent).toContain("own link for families");
    const download = Array.from(container.querySelectorAll("a")).find((a) => a.textContent === "here")!;
    expect(download.getAttribute("href")).toBe("https://puenpublishing.com/api/handbill/NEWCODE2?layout=single&ink=color");
    expect(status.textContent).toContain("once your church is confirmed");

    await act(async () => { Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Copy link")!.click(); });
    expect(writeText).toHaveBeenCalledWith("https://puenpublishing.com/c/NEWCODE2");
    expect(container.textContent).toContain("Copied.");
  });

  it("asks for a missing required field without sending anything", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    mount();
    type("jf-name", "Grace Church");
    await submit();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.querySelector("#jf-contactName-error")?.textContent).toContain("person we should contact");
    expect(document.activeElement?.id).toBe("jf-contactName");
  });

  it("shows the server's message under the field it names", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(json({ error: "A Church or school with this name is already registered.", field: "name" }, 409))));
    mount();
    fill();
    await submit();
    expect(container.querySelector("#jf-name-error")?.textContent).toContain("already registered");
    expect(container.querySelector("#jf-name")?.getAttribute("aria-invalid")).toBe("true");
  });

  it("shows a general message for an answer with no field, and when the site cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(json({ error: "This sign up link is not valid." }, 404))));
    mount();
    fill();
    await submit();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("not valid");

    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("offline"))));
    await submit();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("could not reach the server");
  });

  it("sends one sign up however fast Register is pressed twice", async () => {
    let finish: (r: Response) => void = () => {};
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    mount();
    fill();
    await submit();
    await submit();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => { finish(json({ success: true, name: "Grace Church", link: "x" })); });
  });

  it("asks for countries only for a Division", () => {
    mount("division");
    expect(container.querySelector("#jf-countries")).not.toBeNull();
    act(() => root.unmount());
    container.remove();
    mount("union");
    expect(container.querySelector("#jf-countries")).toBeNull();
  });
});
