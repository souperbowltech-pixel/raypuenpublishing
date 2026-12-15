import { describe, it, expect } from "vitest";
import {
  CHILD_LEVEL, checkParentPresence, isPartnerLevel, newPartnerCode, PARENT_LEVEL, PARTNER_CODE_ALPHABET,
  PARTNER_CODE_LENGTH, PARTNER_LEVELS, parsePartnerCursor, partnerCursor, readParentId, validatePartnerFields,
} from "@/lib/partners";

const ID = "8f14e45f-ceea-4e6b-a1a8-7b9d2b5c1e01";

describe("the five levels", () => {
  it("chains each level to the one above and below, with nothing above the top or below a church", () => {
    expect(PARENT_LEVEL.general_conference).toBeNull();
    expect(CHILD_LEVEL.church).toBeNull();
    for (const level of PARTNER_LEVELS) {
      const above = PARENT_LEVEL[level];
      if (above) expect(CHILD_LEVEL[above]).toBe(level);
    }
  });

  it("knows a level only by its exact key", () => {
    expect(isPartnerLevel("union")).toBe(true);
    for (const bad of ["Union", "region", "", null, 3]) expect(isPartnerLevel(bad)).toBe(false);
  });
});

describe("checkParentPresence", () => {
  it("lets only the General Conference and a church stand with nothing above them", () => {
    expect(checkParentPresence("general_conference", null)).toBeNull();
    expect(checkParentPresence("church", null)).toBeNull();
    for (const level of ["division", "union", "conference"] as const) {
      expect(checkParentPresence(level, null)).toMatchObject({ ok: false, field: "parentId" });
    }
  });

  it("refuses anything above the General Conference", () => {
    expect(checkParentPresence("general_conference", ID)).toMatchObject({ field: "parentId" });
    expect(checkParentPresence("union", ID)).toBeNull();
  });
});

describe("readParentId", () => {
  it("reads none, a uuid (lower case), or marks anything else invalid", () => {
    expect(readParentId(null)).toBeNull();
    expect(readParentId(undefined)).toBeNull();
    expect(readParentId("")).toBeNull();
    expect(readParentId(ID.toUpperCase())).toBe(ID);
    expect(readParentId("../x")).toBeUndefined();
    expect(readParentId(42)).toBeUndefined();
  });
});

describe("validatePartnerFields", () => {
  it("trims a name and folds its inner spaces", () => {
    const r = validatePartnerFields({ name: "  Pacific   Union\tConference " }, "union");
    expect(r).toEqual({ ok: true, value: { name: "Pacific Union Conference", countries: [], contactName: null, contactEmail: null } });
  });

  it("keeps names in any script", () => {
    const r = validatePartnerFields({ name: "Iglesia Adventista Hispana de Español 한국" }, "church");
    expect(r.ok && r.value.name).toBe("Iglesia Adventista Hispana de Español 한국");
  });

  it("refuses an empty, one-letter, too long, non-text or control-character name", () => {
    for (const name of ["", "   ", "A", "x".repeat(121), 12, null, "Bad\u0000name", "Bad\u0085name"]) {
      expect(validatePartnerFields({ name }, "church")).toMatchObject({ ok: false, field: "name" });
    }
    expect(validatePartnerFields({ name: "x".repeat(120) }, "church").ok).toBe(true);
  });

  it("counts characters as the database does, so one wide character is too short and 120 of them fit", () => {
    expect(validatePartnerFields({ name: "\u{20000}" }, "church")).toMatchObject({ ok: false, field: "name" });
    expect(validatePartnerFields({ name: "\u{20000}".repeat(120) }, "church").ok).toBe(true);
  });

  it("refuses invisible characters that could make one name look like another", () => {
    for (const name of ["Grace\u200BChurch", "Grace \u202Ehcruhc", "\uFEFFGrace Church", "Grace\u2066 Church"]) {
      expect(validatePartnerFields({ name }, "church")).toMatchObject({ ok: false, field: "name" });
    }
  });

  it("reads a Division's countries from text or a list, upper case and without repeats", () => {
    expect(validatePartnerFields({ name: "North American Division", countries: "us, ca  US" }, "division"))
      .toMatchObject({ ok: true, value: { countries: ["US", "CA"] } });
    expect(validatePartnerFields({ name: "North American Division", countries: ["us", "ca"] }, "division"))
      .toMatchObject({ ok: true, value: { countries: ["US", "CA"] } });
    expect(validatePartnerFields({ name: "North American Division", countries: "" }, "division"))
      .toMatchObject({ ok: true, value: { countries: [] } });
  });

  it("refuses countries that are not two letters, too many, or on any level but a Division", () => {
    for (const countries of ["USA", "U1", ["us", 4], { us: true }]) {
      expect(validatePartnerFields({ name: "North American Division", countries }, "division")).toMatchObject({ ok: false, field: "countries" });
    }
    const many = Array.from({ length: 61 }, (_, i) => String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26)));
    expect(validatePartnerFields({ name: "Too Many Division", countries: many }, "division")).toMatchObject({ field: "countries" });
    expect(validatePartnerFields({ name: "Pacific Union", countries: "US" }, "union")).toMatchObject({ ok: false, field: "countries" });
  });

  it("keeps an optional contact, with the email checked and lower-cased", () => {
    expect(validatePartnerFields({ name: "Grace Church", contactName: " Pastor  John ", contactEmail: " John@Church.Example " }, "church"))
      .toMatchObject({ ok: true, value: { contactName: "Pastor John", contactEmail: "john@church.example" } });
    expect(validatePartnerFields({ name: "Grace Church", contactName: "", contactEmail: "  " }, "church"))
      .toMatchObject({ ok: true, value: { contactName: null, contactEmail: null } });
  });

  it("refuses a bad contact email or a contact that is not text or too long", () => {
    expect(validatePartnerFields({ name: "Grace Church", contactEmail: "not-an-email" }, "church")).toMatchObject({ field: "contactEmail" });
    expect(validatePartnerFields({ name: "Grace Church", contactEmail: 5 }, "church")).toMatchObject({ field: "contactEmail" });
    expect(validatePartnerFields({ name: "Grace Church", contactName: 5 }, "church")).toMatchObject({ field: "contactName" });
    expect(validatePartnerFields({ name: "Grace Church", contactName: "x".repeat(101) }, "church")).toMatchObject({ field: "contactName" });
  });
});

describe("newPartnerCode", () => {
  it("makes codes of the set length from the unambiguous alphabet, none repeated in a thousand", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const code = newPartnerCode();
      expect(code).toHaveLength(PARTNER_CODE_LENGTH);
      for (const ch of code) expect(PARTNER_CODE_ALPHABET).toContain(ch);
      seen.add(code);
    }
    expect(seen.size).toBe(1000);
  });

  it("matches the database's check on the code", () => {
    expect(newPartnerCode()).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/);
  });
});

describe("the paging cursor", () => {
  it("round-trips, including a name that contains the separator", () => {
    const cursor = partnerCursor({ sortName: "first | church", id: ID });
    expect(parsePartnerCursor(cursor)).toEqual({ name: "first | church", id: ID });
  });

  it("treats anything malformed as the first page", () => {
    for (const raw of [undefined, 3, "", "name", `|${ID}`, "name|not-a-uuid", `${"x".repeat(400)}|${ID}`]) {
      expect(parsePartnerCursor(raw)).toBeNull();
    }
  });
});
