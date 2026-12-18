import { describe, it, expect, afterEach, vi } from "vitest";
import {
  joinLevel, joinUrl, parseJoinCode, signupEmailText, signupNoticeText, validateSignup,
} from "@/lib/partner-signup";

afterEach(() => { vi.unstubAllEnvs(); });

describe("parseJoinCode", () => {
  it("forgives case, spaces and dashes, as a code read off paper", () => {
    expect(parseJoinCode("abcd efgh")).toBe("ABCDEFGH");
    expect(parseJoinCode(" ABCD-EFGH ")).toBe("ABCDEFGH");
  });

  it("refuses anything that cannot be a code", () => {
    for (const raw of ["", "ABCDEFG", "ABCDEFGHJ", "ABCDEFG0", "ABCDEFGI", "ABCDEFGL", "ABCDEFG1", "ABCDÉFGH", "../admin", 12345678, null, undefined, ["ABCDEFGH"]]) {
      expect(parseJoinCode(raw)).toBeNull();
    }
  });
});

describe("joinLevel", () => {
  it("registers the level directly under the link's owner, and nothing under a church", () => {
    expect(joinLevel("general_conference")).toBe("division");
    expect(joinLevel("division")).toBe("union");
    expect(joinLevel("union")).toBe("conference");
    expect(joinLevel("conference")).toBe("church");
    expect(joinLevel("church")).toBeNull();
  });
});

describe("joinUrl", () => {
  it("always uses our own domain", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.puenpublishing.com/");
    expect(joinUrl("ABCDEFGH")).toBe("https://www.puenpublishing.com/join/ABCDEFGH");
  });
});

describe("validateSignup", () => {
  const base = { name: "Grace Church", contactName: "Pastor John", contactEmail: "John@Church.example" };

  it("accepts a full sign up and tidies it", () => {
    expect(validateSignup({ ...base, name: "  Grace   Church " }, "church")).toEqual({
      ok: true,
      value: { name: "Grace Church", countries: [], contactName: "Pastor John", contactEmail: "john@church.example" },
    });
  });

  it("requires a contact name and email, because the new link is sent there", () => {
    expect(validateSignup({ ...base, contactName: "" }, "church")).toMatchObject({ ok: false, field: "contactName" });
    expect(validateSignup({ ...base, contactName: undefined }, "church")).toMatchObject({ ok: false, field: "contactName" });
    expect(validateSignup({ ...base, contactEmail: "  " }, "church")).toMatchObject({ ok: false, field: "contactEmail" });
    expect(validateSignup({ ...base, contactEmail: "not an email" }, "church")).toMatchObject({ ok: false, field: "contactEmail" });
  });

  it("keeps Ray's rules for names and countries", () => {
    expect(validateSignup({ ...base, name: "G" }, "church")).toMatchObject({ ok: false, field: "name" });
    expect(validateSignup({ ...base, name: "Grace​Church" }, "church")).toMatchObject({ ok: false, field: "name" });
    expect(validateSignup({ ...base, countries: "US" }, "union")).toMatchObject({ ok: false, field: "countries" });
    expect(validateSignup({ ...base, name: "Inter-American Division", countries: "mx, us" }, "division"))
      .toMatchObject({ ok: true, value: { countries: ["MX", "US"] } });
  });

  it("accepts names in any script", () => {
    expect(validateSignup({ ...base, name: "Iglesia Adventista Hispana de Español" }, "church").ok).toBe(true);
    expect(validateSignup({ ...base, name: "서울 중앙 교회" }, "church").ok).toBe(true);
  });
});

describe("emails", () => {
  it("tells the new body its link and who to send it to", () => {
    const text = signupEmailText({ name: "Southern California Conference", level: "conference", ownerName: "Pacific Union", link: "https://puenpublishing.com/join/ABCDEFGH" });
    expect(text).toContain("registered as a Conference under Pacific Union");
    expect(text).toContain("https://puenpublishing.com/join/ABCDEFGH");
    expect(text).toContain("Send this link to each Church or school under you");
  });

  it("gives a church its family link and its handbill, not a link to pass down", () => {
    const text = signupEmailText({
      name: "Grace Church", level: "church", ownerName: "Southern California Conference",
      link: "https://puenpublishing.com/c/ABCDEFGH", handbill: "https://puenpublishing.com/api/handbill/ABCDEFGH",
    });
    expect(text).toContain("Your church's own link for families:");
    expect(text).toContain("https://puenpublishing.com/c/ABCDEFGH");
    expect(text).toContain("counted for Grace Church");
    expect(text).toContain("https://puenpublishing.com/api/handbill/ABCDEFGH");
    expect(text).toContain("once your church is confirmed");
    expect(text).not.toContain("Send this link");
  });

  it("gives Ray the new body without its email address", () => {
    const text = signupNoticeText({ name: "Grace Church", level: "church", ownerName: "Southern California Conference", contactName: "Pastor John", ownerAsked: false });
    expect(text).toContain("A new Church or school signed up through the link of Southern California Conference");
    expect(text).toContain("Pastor John");
    expect(text).not.toContain("@");
    expect(text).toContain("Please confirm it on that page");
  });

  it("names the sharer who brought a church in, since there is no body above it", () => {
    const text = signupEmailText({ name: "Grace Church", level: "church", ownerName: "Ana", link: "x", broughtInBy: "Ana" });
    expect(text).toContain("Grace Church is now registered as a Church or school in the Puen Publishing church network, brought in by Ana.");
    expect(text).not.toContain("under Ana");
  });

  it("tells Ray when the body above was asked to confirm", () => {
    const text = signupNoticeText({ name: "Grace Church", level: "church", ownerName: "Southern California Conference", contactName: "Pastor John", ownerAsked: true });
    expect(text).toContain("Southern California Conference was emailed to confirm it");
  });
});
