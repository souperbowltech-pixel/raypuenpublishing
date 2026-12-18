import { describe, it, expect } from "vitest";
import { sharerEmailText, sharerHandbillUrl, sharerNoticeText, sharerUrl, sharerUrlForPrint, validateSharer } from "@/lib/sharers";

describe("validateSharer", () => {
  it("accepts a name and an email, tidied", () => {
    expect(validateSharer({ name: "  Ana   María ", email: " Ana@Example.COM " })).toEqual({ ok: true, value: { name: "Ana María", email: "ana@example.com" } });
    expect(validateSharer({ name: "O'Brien-Smith Jr.", email: "a@b.co" }).ok).toBe(true);
    expect(validateSharer({ name: "Zoë", email: "a@b.co" }).ok).toBe(true);
    expect(validateSharer({ name: "Ab", email: "a@b.co" }).ok).toBe(true);
    expect(validateSharer({ name: "A".repeat(60), email: "a@b.co" }).ok).toBe(true);
  });

  it("names the field that is wrong", () => {
    expect(validateSharer({ name: "A", email: "a@b.co" })).toMatchObject({ ok: false, field: "name" });
    expect(validateSharer({ name: "x".repeat(61), email: "a@b.co" })).toMatchObject({ ok: false, field: "name" });
    // No links or markup in a name that may be printed on a handbill.
    expect(validateSharer({ name: "visit scam.example/now", email: "a@b.co" })).toMatchObject({ ok: false, field: "name" });
    expect(validateSharer({ name: "<b>Ana</b>", email: "a@b.co" })).toMatchObject({ ok: false, field: "name" });
    for (const name of ["Ana scam.example", "Go to freekits.example", "John 3rd", "Ana \u{1F600}", "...", "   ", `A${"̶".repeat(13)}na`]) {
      expect(validateSharer({ name, email: "a@b.co" })).toMatchObject({ ok: false, field: "name" });
    }
    expect(validateSharer({ name: 42, email: "a@b.co" })).toMatchObject({ ok: false, field: "name" });
    expect(validateSharer({ name: "Ana", email: "nope" })).toMatchObject({ ok: false, field: "email" });
  });
});

describe("sharer links and emails", () => {
  it("builds the link, the printed form and the handbill links on our own domain", () => {
    expect(sharerUrl("ABCDEFGH")).toMatch(/^https?:\/\/[^/]+\/s\/ABCDEFGH$/);
    expect(sharerUrlForPrint("ABCDEFGH")).toMatch(/^[^/]+\/s\/ABCDEFGH$/);
    expect(sharerHandbillUrl("ABCDEFGH", "two-up", "bw")).toMatch(/\/api\/handbill\/s\/ABCDEFGH\?layout=two-up&ink=bw$/);
  });

  it("gives the sharer their link, all four handbills, and their church when they have one", () => {
    const text = sharerEmailText({ name: "Ana", code: "ABCDEFGH", churchName: "Grace Church" });
    expect(text).toContain("Hello Ana,");
    expect(text).toMatch(/\/s\/ABCDEFGH\n/);
    expect(text).toContain("counted for you and for Grace Church.");
    expect(text.match(/\/api\/handbill\/s\/ABCDEFGH/g)).toHaveLength(4);
    expect(sharerEmailText({ name: "Ana", code: "ABCDEFGH", churchName: null })).toContain("counted for you.");
    expect(text).toMatch(/\/join\/s\/ABCDEFGH$/m);
  });

  it("tells Ray who registered without copying their address", () => {
    const text = sharerNoticeText({ name: "Ana", churchName: null });
    expect(text).toContain("Ana confirmed their email");
    expect(text).not.toContain("@");
  });
});
