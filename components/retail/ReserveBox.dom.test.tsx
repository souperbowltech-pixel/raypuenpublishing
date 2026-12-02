// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ReserveBox } from "@/components/retail/ReserveBox";

/**
 * The reserve form sends the book it was given to /api/reserve, tells the
 * parent plainly whether it worked, and cannot be sent twice while saving.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200 })));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function fill(id: string, values: Record<string, string>) {
  for (const [field, value] of Object.entries(values)) {
    (container.querySelector(`#${id}-${field}`) as HTMLInputElement).value = value;
  }
}

const submit = () =>
  act(async () => {
    container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

const sentBody = () => JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));

describe("ReserveBox", () => {
  it("reserves Geezy Goober unless told otherwise, under the #buy anchor", async () => {
    act(() => root.render(<ReserveBox />));
    expect(container.querySelector("#buy")).not.toBeNull();
    expect(container.textContent).toContain("Nothing to pay today");
    fill("buy", { name: "Maria Santos", email: "maria@family.example", copies: "2" });
    await submit();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/reserve");
    expect(sentBody()).toEqual({ name: "Maria Santos", email: "maria@family.example", copies: "2", website: "", book: "geezy-book-1" });
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Your copy is reserved");
    expect(container.querySelector("form")).toBeNull();
  });

  it("reserves the book it is given, with its own field ids", async () => {
    act(() => root.render(<ReserveBox book="neighborhood-book-1" id="order" />));
    expect(container.querySelector('label[for="order-email"]')).not.toBeNull();
    fill("order", { name: "Ana", email: "ana@family.example" });
    await submit();
    expect(sentBody().book).toBe("neighborhood-book-1");
  });

  it("shows the server's message and keeps the form when the reservation is refused", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "Please enter a valid email address.", field: "email" }), { status: 400 }));
    act(() => root.render(<ReserveBox />));
    fill("buy", { name: "Ana", email: "x" });
    await submit();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Please enter a valid email address.");
    expect(container.querySelector("form")).not.toBeNull();
  });

  it("says the site could not be reached when the network fails", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    act(() => root.render(<ReserveBox />));
    fill("buy", { name: "Ana", email: "ana@family.example" });
    await submit();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("could not reach the website");
  });

  it("sends once while a reservation is still saving", async () => {
    let finish: (r: Response) => void = () => {};
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (finish = resolve)));
    act(() => root.render(<ReserveBox />));
    fill("buy", { name: "Ana", email: "ana@family.example" });
    await submit();
    await submit();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((container.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish(new Response(JSON.stringify({ success: true }), { status: 200 })));
  });
});
