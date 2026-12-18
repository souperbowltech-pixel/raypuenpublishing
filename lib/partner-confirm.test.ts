import { describe, it, expect } from "vitest";
import {
  CONFIRM_DAYS, confirmEmailText, confirmExpiry, confirmUrl, hashConfirmToken, newConfirmToken, parseConfirmToken,
} from "@/lib/partner-confirm";

describe("confirm tokens", () => {
  it("makes a fresh, unguessable token each time, in the shape the parser accepts", () => {
    const a = newConfirmToken();
    const b = newConfirmToken();
    expect(a).toMatch(/^CF-[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(parseConfirmToken(a)).toBe(a);
    expect(parseConfirmToken(` ${a}\n`)).toBe(a);
  });

  it("refuses anything that cannot be a token, so the database is never asked", () => {
    for (const raw of [undefined, null, 42, "", "CF-short", `XX-${"a".repeat(43)}`, `CF-${"a".repeat(42)}!`, `CF-${"a".repeat(44)}`]) {
      expect(parseConfirmToken(raw)).toBeNull();
    }
  });

  it("stores only a SHA-256 hash, the same one every time for the same token", () => {
    const token = newConfirmToken();
    const hash = hashConfirmToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashConfirmToken(token));
    expect(hash).not.toBe(hashConfirmToken(newConfirmToken()));
  });

  it("lasts the stated number of days", () => {
    const now = Date.parse("2026-12-18T00:00:00.000Z");
    expect(confirmExpiry(now)).toBe(new Date(now + CONFIRM_DAYS * 86_400_000).toISOString());
  });

  it("links to the confirm page on our own domain", () => {
    expect(confirmUrl("CF-abc")).toMatch(/^https?:\/\/[^/]+\/confirm\/CF-abc$/);
  });
});

describe("the confirm email", () => {
  it("names the new body, its level and the body above, with the link and how long it works", () => {
    const text = confirmEmailText({ name: "Grace Church", level: "church", ownerName: "Southern California Conference", link: "https://x/confirm/CF-a" });
    expect(text).toContain("Grace Church has signed up as a Church or school under Southern California Conference");
    expect(text).toContain("https://x/confirm/CF-a");
    expect(text).toContain(`${CONFIRM_DAYS} days`);
    expect(text).toContain("ignore this email");
  });
});
