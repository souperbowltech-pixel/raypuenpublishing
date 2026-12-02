import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isLikelyBot, validateReservation, RESERVATION_MAX_COPIES, RESERVATION_NAME_MAX } from "@/lib/reservations";

const valid = (over: Record<string, unknown> = {}) => ({
  name: "Maria Santos",
  email: "Maria@Family.example",
  book: "geezy-book-1",
  copies: "2",
  ...over,
});

describe("validateReservation", () => {
  it("accepts a normal reservation and normalises the email", () => {
    expect(validateReservation(valid())).toEqual({
      ok: true,
      value: { name: "Maria Santos", email: "maria@family.example", book: "geezy-book-1", copies: 2 },
    });
  });

  it("accepts the Neighborhood Chronicles book and a numeric copies value", () => {
    const r = validateReservation(valid({ book: "neighborhood-book-1", copies: 1 }));
    expect(r.ok && r.value.book).toBe("neighborhood-book-1");
  });

  it("keeps a name in any script and collapses spaces", () => {
    const r = validateReservation(valid({ name: "  José   Núñez 李 " }));
    expect(r.ok && r.value.name).toBe("José Núñez 李");
  });

  it.each([
    ["missing", undefined],
    ["empty", "   "],
    ["not text", 42],
    ["only invisible marks", "​‮"],
    ["a lone surrogate", "Ana\uD800"],
  ])("refuses a name that is %s", (_label, name) => {
    expect(validateReservation(valid({ name }))).toMatchObject({ ok: false, field: "name" });
  });

  it("strips bidi overrides so a name cannot read backwards for Ray", () => {
    const r = validateReservation(valid({ name: "Ana‮ Lopez" }));
    expect(r.ok && r.value.name).toBe("Ana Lopez");
  });

  it("counts the name length in code points, as Postgres does", () => {
    expect(validateReservation(valid({ name: "😀".repeat(RESERVATION_NAME_MAX) })).ok).toBe(true);
    expect(validateReservation(valid({ name: "a".repeat(RESERVATION_NAME_MAX + 1) }))).toMatchObject({ ok: false, field: "name" });
  });

  it.each(["", "not-an-email", "a@b", "a?cc=x@y.com", "a@b.com/x", ["a@b.com"], "a​@b.com", null])(
    "refuses the email %j",
    (email) => {
      expect(validateReservation(valid({ email }))).toMatchObject({ ok: false, field: "email" });
    }
  );

  it.each([undefined, "", "geezy-book-2", "__proto__", "toString", 1])("refuses the book %j", (book) => {
    expect(validateReservation(valid({ book }))).toMatchObject({ ok: false, field: "book" });
  });

  it.each([0, -1, 1.5, "1.5", "abc", "", null, true, RESERVATION_MAX_COPIES + 1, "1e1", NaN])(
    "refuses copies %j",
    (copies) => {
      expect(validateReservation(valid({ copies }))).toMatchObject({ ok: false, field: "copies" });
    }
  );

  it("accepts copies with spaces around the digits", () => {
    const r = validateReservation(valid({ copies: "  3 " }));
    expect(r.ok && r.value.copies).toBe(3);
  });

  it.each([["99999999999999999999"], [{ n: 1 }], [[2]]])("refuses copies %j", (copies) => {
    expect(validateReservation(valid({ copies }))).toMatchObject({ ok: false, field: "copies" });
  });

  it("folds case and spaces in the email, so one parent is one row", () => {
    const r = validateReservation(valid({ email: "  Maria@FAMILY.Example " }));
    expect(r.ok && r.value.email).toBe("maria@family.example");
  });

  it.each(["Visit http://evil.example", "www.prize.example", "Maria example.com", "ftp://x"])(
    "refuses a web address as a name: %s",
    (name) => {
      expect(validateReservation(valid({ name }))).toMatchObject({ ok: false, field: "name", error: "Please enter just your name." });
    }
  );

  it("keeps an ordinary name with a full stop", () => {
    expect(validateReservation(valid({ name: "Dr. Ana M. Lopez Jr." })).ok).toBe(true);
  });

  it("accepts the largest allowed number of copies", () => {
    expect(validateReservation(valid({ copies: RESERVATION_MAX_COPIES })).ok).toBe(true);
  });
});

describe("isLikelyBot", () => {
  it("is false for a person, who never sees the field", () => {
    expect(isLikelyBot({})).toBe(false);
    expect(isLikelyBot({ website: "" })).toBe(false);
    expect(isLikelyBot({ website: null })).toBe(false);
  });

  it("is true for anything a bot puts there", () => {
    expect(isLikelyBot({ website: "http://spam.example" })).toBe(true);
    expect(isLikelyBot({ website: 1 })).toBe(true);
  });
});

describe("the table keeps the same rules", () => {
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261202_create_reservations.sql"), "utf8");

  it("has the same name and copies limits", () => {
    expect(sql).toContain(`char_length(name) between 1 and ${RESERVATION_NAME_MAX}`);
    expect(sql).toContain(`copies between 1 and ${RESERVATION_MAX_COPIES}`);
  });

  it("allows only the books the site sells, one row per email and book", () => {
    expect(sql).toContain("book in ('geezy-book-1', 'neighborhood-book-1')");
    expect(sql).toContain("unique (email, book)");
  });

  it("is closed to the public keys", () => {
    expect(sql).toContain("enable row level security");
    expect(sql).toContain("revoke all on public.reservations from anon, authenticated");
  });
});
