import { describe, it, expect } from "vitest";
import { churchUrl, churchUrlForPrint, handbillInk, handbillLayout, handbillUrl } from "@/lib/church-link";
import { readChurchCookie } from "@/lib/church-cookie";

describe("church links", () => {
  it("builds the family link on our own domain, and a printable form without the scheme", () => {
    expect(churchUrl("ABCDEFGH")).toMatch(/^https?:\/\/[^/]+\/c\/ABCDEFGH$/);
    expect(churchUrlForPrint("ABCDEFGH")).toMatch(/^[^/]+\/c\/ABCDEFGH$/);
  });

  it("reads a cookie only when it holds a possible code", () => {
    expect(readChurchCookie("abcd efgh")).toBe("ABCDEFGH");
    expect(readChurchCookie(undefined)).toBeNull();
    expect(readChurchCookie("")).toBeNull();
    expect(readChurchCookie("<script>")).toBeNull();
    expect(readChurchCookie("ABCDEFG1")).toBeNull();
  });

  it("falls back to the single colour handbill for anything unknown", () => {
    expect(handbillLayout("two-up")).toBe("two-up");
    expect(handbillLayout("four-up")).toBe("single");
    expect(handbillLayout(null)).toBe("single");
    expect(handbillInk("bw")).toBe("bw");
    expect(handbillInk("cmyk")).toBe("color");
    expect(handbillUrl("ABCDEFGH", "two-up", "bw")).toMatch(/\/api\/handbill\/ABCDEFGH\?layout=two-up&ink=bw$/);
  });
});
