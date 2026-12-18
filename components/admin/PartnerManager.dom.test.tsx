// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PartnerManager } from "@/components/admin/PartnerManager";
import type { Partner } from "@/lib/partners";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
const partner = (over: Partial<Partner> = {}): Partner => ({
  id: id(1),
  name: "North American Division",
  level: "division",
  parentId: id(900),
  countries: ["US", "CA"],
  contactName: null,
  contactEmail: null,
  createdAt: "2026-12-14T10:00:00.000Z",
  childCount: 0,
  code: "NADCODE2",
  status: "confirmed",
  ...over,
});
const gc = partner({ id: id(900), name: "General Conference", level: "general_conference", parentId: null, countries: [], childCount: 1 });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let container: HTMLDivElement;
let root: Root;
function mount(props: React.ComponentProps<typeof PartnerManager>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<PartnerManager {...props} />));
}

const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
function type(selector: string, value: string) {
  const input = container.querySelector(selector) as HTMLInputElement;
  act(() => {
    inputSetter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const button = (text: string) => Array.from(container.querySelectorAll("button")).find((b) => b.textContent === text)!;
const submit = (form: Element) =>
  act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
const sent = (fetchMock: ReturnType<typeof vi.fn>, call = 0) =>
  JSON.parse(String((fetchMock.mock.calls[call] as unknown as [string, RequestInit])[1].body));

beforeEach(() => refresh.mockReset());
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the church network on /admin/partners", () => {
  it("shows each body's sign up link for the level below, with Copy, and marks a body that signed itself up", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    mount({ parent: gc, rows: [partner({ status: "pending" })] });
    expect(container.textContent).toContain("Pending");
    expect(container.textContent).toContain("Sign up link for Unions:");
    expect(container.textContent).toContain("/join/NADCODE2");
    await click(container.querySelector('[aria-label="Copy the sign up link of North American Division"]')!);
    expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/join\/NADCODE2$/));
    expect(container.textContent).toContain("Copied.");
  });

  it("shows no link for a church, whose code is for families, nor before the migration gives a code", () => {
    const conference = partner({ id: id(5), name: "Southern California Conference", level: "conference", countries: [] });
    mount({ parent: conference, rows: [partner({ id: id(6), name: "Grace Church", level: "church", parentId: id(5), countries: [], code: "CHURCH22" })] });
    expect(container.textContent).not.toContain("Sign up link");
    expect(container.textContent).not.toContain("Pending");
    act(() => root.unmount());
    container.remove();
    mount({ parent: gc, rows: [partner({ code: "" })] });
    expect(container.textContent).not.toContain("Sign up link");
  });


  it("says which sharer brought a church in", () => {
    mount({ parent: null, rows: [partner({ id: id(6), name: "Grace Church", level: "church", parentId: null, countries: [], code: "CHURCH22", broughtInByName: "Ana" })] });
    expect(container.textContent).toContain("Brought in by Ana");
  });

  it("gives a church its family link to copy and its four handbills, and no other level", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const conference = partner({ id: id(5), name: "Southern California Conference", level: "conference", countries: [] });
    mount({ parent: conference, rows: [partner({ id: id(6), name: "Grace Church", level: "church", parentId: id(5), countries: [], code: "CHURCH22" })] });
    expect(container.textContent).toContain("Family link:");
    await click(container.querySelector('button[aria-label="Copy the family link of Grace Church"]')!);
    expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/c\/CHURCH22$/));
    const handbills = Array.from(container.querySelectorAll('a[aria-label$="handbill of Grace Church"]')).map((a) => a.getAttribute("href"));
    expect(handbills).toEqual([
      expect.stringMatching(/\/api\/handbill\/CHURCH22\?layout=single&ink=color$/),
      expect.stringMatching(/\/api\/handbill\/CHURCH22\?layout=single&ink=bw$/),
      expect.stringMatching(/\/api\/handbill\/CHURCH22\?layout=two-up&ink=color$/),
      expect.stringMatching(/\/api\/handbill\/CHURCH22\?layout=two-up&ink=bw$/),
    ]);
    act(() => root.unmount());
    container.remove();
    mount({ parent: gc, rows: [partner()] });
    expect(container.textContent).not.toContain("Family link:");
    expect(container.textContent).not.toContain("Handbill:");
  });

  it("at the top, offers the General Conference or a church with nothing above it", () => {
    mount({ parent: null, rows: [] });
    const options = Array.from(container.querySelectorAll("#pa-level option")).map((o) => o.textContent);
    expect(options).toEqual(["General Conference", "Church or school with no Conference above it"]);
    expect(container.textContent).toContain("Nothing here yet");
  });

  it("under a body, presets the add form to the next level down and its place", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(json({ id: id(2) }, 201)));
    vi.stubGlobal("fetch", fetchMock);
    mount({ parent: partner(), rows: [] });
    expect(container.textContent).toContain("Add a Union under North American Division");
    expect(container.querySelector("#pa-level")).toBeNull();
    // Countries belong to a Division only.
    expect(container.querySelector("#pa-countries")).toBeNull();

    type("#pa-name", "Pacific Union");
    await submit(container.querySelector('form[aria-labelledby="partner-add"]')!);
    expect(sent(fetchMock)).toEqual({ action: "create", level: "union", parentId: id(1), name: "Pacific Union", contactName: "", contactEmail: "", countries: "" });
    expect(container.textContent).toContain("Added Pacific Union.");
    expect(refresh).toHaveBeenCalled();
  });

  it("asks for countries when the form adds a Division", () => {
    mount({ parent: gc, rows: [partner()] });
    expect(container.querySelector("#pa-countries")).not.toBeNull();
    expect(container.textContent).toContain("countries US, CA");
  });

  it("shows the server's message next to the field it names", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(json({ error: "There is already one with this name in the same place.", field: "name" }, 409))));
    mount({ parent: partner(), rows: [] });
    type("#pa-name", "Pacific Union");
    await submit(container.querySelector('form[aria-labelledby="partner-add"]')!);
    expect(container.querySelector('[role="alert"]')!.textContent).toBe("There is already one with this name in the same place.");
    expect(container.querySelector("#pa-name")!.getAttribute("aria-invalid")).toBe("true");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("says plainly when the list cannot be read", () => {
    mount({ parent: null, rows: null });
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("cannot be read right now");
  });

  it("offers Remove only when nothing sits under a body", async () => {
    mount({ parent: gc, rows: [partner({ childCount: 3 })] });
    await click(button("Edit"));
    expect(button("Remove")).toBeUndefined();
    act(() => root.unmount());
    container.remove();

    mount({ parent: gc, rows: [partner({ childCount: 0 })] });
    await click(button("Edit"));
    expect(button("Remove")).toBeDefined();
  });

  it("removes after a confirm, and not without one", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(json({ ok: true })));
    vi.stubGlobal("fetch", fetchMock);
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    mount({ parent: gc, rows: [partner()] });
    await click(button("Edit"));
    await click(button("Remove"));
    expect(fetchMock).not.toHaveBeenCalled();
    await click(button("Remove"));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(sent(fetchMock)).toEqual({ action: "delete", id: id(1) });
    expect(refresh).toHaveBeenCalled();
  });

  it("moves a body under another one found by name, and keeps its place otherwise", async () => {
    const union = partner({ id: id(3), name: "Pacific Union", level: "union", parentId: id(1), countries: [] });
    const fetchMock = vi.fn((_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      return Promise.resolve(body.action === "search"
        ? json({ hits: [{ id: id(4), name: "Atlantic Division", level: "division" }] })
        : json({ ok: true }));
    });
    vi.stubGlobal("fetch", fetchMock);
    mount({ parent: partner(), rows: [union] });
    await click(button("Edit"));

    type('input[type="search"]', "atlantic");
    await click(button("Find"));
    expect(sent(fetchMock)).toEqual({ action: "search", query: "atlantic", level: "division" });
    const radio = Array.from(container.querySelectorAll('input[type="radio"]'))
      .find((r) => r.parentElement!.textContent!.includes("Atlantic Division"))!;
    await click(radio);
    await submit(container.querySelector(`#pe-${id(3)}-name`)!.closest("form")!);
    expect(sent(fetchMock, 1)).toMatchObject({ action: "update", id: id(3), parentId: id(4), name: "Pacific Union" });
  });

  it("drops an earlier choice when Ray searches again, so Save never moves under a body no longer shown", async () => {
    const union = partner({ id: id(3), name: "Pacific Union", level: "union", parentId: id(1), countries: [] });
    let answer = [{ id: id(4), name: "Atlantic Division", level: "division" }];
    const fetchMock = vi.fn((_url: string, init: RequestInit) =>
      Promise.resolve(JSON.parse(String(init.body)).action === "search" ? json({ hits: answer }) : json({ ok: true })));
    vi.stubGlobal("fetch", fetchMock);
    mount({ parent: partner(), rows: [union] });
    await click(button("Edit"));
    type('input[type="search"]', "atlantic");
    await click(button("Find"));
    await click(Array.from(container.querySelectorAll('input[type="radio"]')).find((r) => r.parentElement!.textContent!.includes("Atlantic"))!);
    answer = [{ id: id(7), name: "Inter-European Division", level: "division" }];
    type('input[type="search"]', "european");
    await click(button("Find"));
    await submit(container.querySelector(`#pe-${id(3)}-name`)!.closest("form")!);
    expect(sent(fetchMock, 2)).toMatchObject({ action: "update", parentId: id(1) });
  });

  it("says so when a search cannot reach the site", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("offline"))));
    mount({ parent: partner(), rows: [partner({ id: id(3), name: "Pacific Union", level: "union", parentId: id(1), countries: [] })] });
    await click(button("Edit"));
    type('input[type="search"]', "atlantic");
    await click(button("Find"));
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("Could not reach the site");
  });

  it("confirms a pending body in one click, once however fast it is pressed, and offers no Confirm on a confirmed one", async () => {
    let finish: (r: Response) => void = () => {};
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    mount({ parent: gc, rows: [partner({ status: "pending" }), partner({ id: id(2), name: "Inter-European Division" })] });
    const confirms = container.querySelectorAll('button[aria-label^="Confirm "]');
    expect(confirms).toHaveLength(1);
    expect(confirms[0].getAttribute("aria-label")).toBe("Confirm North American Division");
    await act(async () => { (confirms[0] as HTMLElement).click(); (confirms[0] as HTMLElement).click(); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sent(fetchMock)).toEqual({ action: "confirm", id: id(1) });
    await act(async () => { finish(json({ ok: true, already: false })); });
    expect(refresh).toHaveBeenCalled();
  });

  it("says why a confirm failed and keeps the body pending", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "The church network list cannot be reached right now." }, 503)));
    mount({ parent: gc, rows: [partner({ status: "pending" })] });
    await click(container.querySelector('button[aria-label="Confirm North American Division"]')!);
    expect(container.querySelector('[role="alert"]')!.textContent).toContain("cannot be reached");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("sends one removal however fast Remove is pressed twice", async () => {
    let finish: (r: Response) => void = () => {};
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mount({ parent: gc, rows: [partner()] });
    await click(button("Edit"));
    const remove = button("Remove");
    await act(async () => { remove.click(); remove.click(); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => { finish(json({ ok: true })); });
  });

  it("lets a church leave its Conference", async () => {
    const church = partner({ id: id(5), name: "Grace Church", level: "church", parentId: id(6), countries: [] });
    const fetchMock = vi.fn(() => Promise.resolve(json({ ok: true })));
    vi.stubGlobal("fetch", fetchMock);
    mount({ parent: partner({ id: id(6), name: "Southern California Conference", level: "conference", countries: [] }), rows: [church] });
    await click(button("Edit"));
    const none = Array.from(container.querySelectorAll('input[type="radio"]'))
      .find((r) => r.parentElement!.textContent!.includes("No Conference above it"))!;
    await click(none);
    await submit(container.querySelector(`#pe-${id(5)}-name`)!.closest("form")!);
    expect(sent(fetchMock)).toMatchObject({ action: "update", id: id(5), parentId: null });
  });

  it("under a church, says nothing more can be added", () => {
    mount({ parent: partner({ level: "church", countries: [] }), rows: [] });
    expect(container.textContent).toContain("nothing sits under it");
    expect(container.querySelector("form")).toBeNull();
  });
});
