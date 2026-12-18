import { describe, it, expect } from "vitest";
import type { Partner } from "@/lib/partner-levels";
import { computeCredits, parseRate, type Rates } from "@/lib/sale-credits";

const body = (id: string, level: Partner["level"], over: Partial<Partner> = {}): Partner => ({
  id, name: id, level, parentId: null, countries: [], contactName: null, contactEmail: null,
  createdAt: "2026-12-18T00:00:00Z", childCount: 0, code: "ABCDEFGH", status: "confirmed", ...over,
});
const gc = body("gc", "general_conference");
const nad = body("nad", "division", { countries: ["US", "CA"] });
const pu = body("pu", "union");
const conf = body("conf", "conference");
const church = body("church", "church");
const line = [gc, nad, pu, conf, church];
// Ray, 11 Dec: church $2.50, Conference $0.50, Union $0.10, one top share $0.10.
const rates: Rates = { church: 250, conference: 50, union: 10, top: 10, sharer: null };
const base = { line, country: "US", copies: 1, rates, sharerId: null, sharerSaleNumber: null };
const byRole = (credits: ReturnType<typeof computeCredits>) => Object.fromEntries(credits.map((c) => [c.role, c]));

describe("computeCredits: the church line", () => {
  it("pays the church, its Conference, its Union and the Division on a US sale, $3.20 a book", () => {
    const credits = computeCredits(base);
    const r = byRole(credits);
    expect(r.church).toMatchObject({ partnerId: "church", amountCents: 250 });
    expect(r.conference).toMatchObject({ partnerId: "conf", amountCents: 50 });
    expect(r.union).toMatchObject({ partnerId: "pu", amountCents: 10 });
    expect(r.top).toMatchObject({ partnerId: "nad", amountCents: 10 });
    expect(credits.reduce((sum, c) => sum + (c.amountCents ?? 0), 0)).toBe(320);
  });

  it("gives the top share to the Division in Canada and to the GC overseas, never both", () => {
    expect(byRole(computeCredits({ ...base, country: "CA" })).top.partnerId).toBe("nad");
    const overseas = computeCredits({ ...base, country: "BR" });
    expect(byRole(overseas).top.partnerId).toBe("gc");
    expect(overseas.filter((c) => c.role === "top")).toHaveLength(1);
    // An unknown country is not the Division's.
    expect(byRole(computeCredits({ ...base, country: null })).top.partnerId).toBe("gc");
  });

  it("multiplies by the copies ordered", () => {
    expect(byRole(computeCredits({ ...base, copies: 3 })).church).toMatchObject({ copies: 3, centsPerCopy: 250, amountCents: 750 });
  });

  it("pays only the church when it signed up before any Conference: the rest stays with the company", () => {
    expect(computeCredits({ ...base, line: [church] }).map((c) => c.role)).toEqual(["church"]);
  });

  it("skips a pending level, and pays nobody in the line for a pending church", () => {
    const roles = computeCredits({ ...base, line: [gc, nad, pu, { ...conf, status: "pending" }, church] }).map((c) => c.role);
    expect(roles).toEqual(["church", "union", "top"]);
    expect(computeCredits({ ...base, line: [gc, nad, pu, conf, { ...church, status: "pending" }] })).toEqual([]);
  });

  it("keeps a pending Division's top share with the company, never moving it to the GC", () => {
    const pendingNad = { ...nad, status: "pending" as const };
    expect(computeCredits({ ...base, line: [gc, pendingNad, pu, conf, church], country: "US" }).map((c) => c.role)).toEqual(["church", "conference", "union"]);
    // Overseas is the GC's either way.
    expect(byRole(computeCredits({ ...base, line: [gc, pendingNad, pu, conf, church], country: "BR" })).top.partnerId).toBe("gc");
    // A pending GC earns nothing overseas.
    expect(computeCredits({ ...base, line: [{ ...gc, status: "pending" }, nad, pu, conf, church], country: "BR" }).map((c) => c.role)).not.toContain("top");
    // A Division with no countries set yet holds none: the GC's.
    expect(byRole(computeCredits({ ...base, line: [gc, { ...nad, countries: [] }, pu, conf, church], country: "US" })).top.partnerId).toBe("gc");
  });

  it("pays no top share when the line has neither a Division for that country nor a GC", () => {
    expect(computeCredits({ ...base, line: [pu, conf, church], country: "US" }).map((c) => c.role)).toEqual(["church", "conference", "union"]);
    expect(computeCredits({ ...base, line: [nad, pu, conf, church], country: "BR" }).map((c) => c.role)).not.toContain("top");
  });

  it("credits nobody without a church line, and nothing for a line that does not end in a church", () => {
    expect(computeCredits({ ...base, line: [] })).toEqual([]);
    expect(computeCredits({ ...base, line: [gc, nad, pu, conf] })).toEqual([]);
  });

  it("records a credit without an amount when Ray has not set that rate", () => {
    expect(byRole(computeCredits({ ...base, rates: { ...rates, church: null } })).church).toMatchObject({ centsPerCopy: null, amountCents: null });
  });
});

describe("computeCredits: a sharer standing in for a missing Conference", () => {
  it("pays the sharer who brought the church in the Conference share, and nothing else above", () => {
    const credits = computeCredits({ ...base, line: [church], standInSharerId: "s9" });
    expect(credits.map((c) => c.role)).toEqual(["church", "stand_in"]);
    expect(byRole(credits).stand_in).toMatchObject({ sharerId: "s9", partnerId: null, centsPerCopy: 50, amountCents: 50 });
  });

  it("gives no stand-in when the church has a Conference, even a pending one, or is itself pending", () => {
    expect(computeCredits({ ...base, standInSharerId: "s9" }).map((c) => c.role)).not.toContain("stand_in");
    expect(computeCredits({ ...base, line: [{ ...conf, status: "pending" }, church], standInSharerId: "s9" }).map((c) => c.role)).not.toContain("stand_in");
    expect(computeCredits({ ...base, line: [{ ...church, status: "pending" }], standInSharerId: "s9" })).toEqual([]);
  });

  it("records the stand-in without an amount when the Conference rate is not set", () => {
    expect(byRole(computeCredits({ ...base, line: [church], standInSharerId: "s9", rates: { ...rates, conference: null } })).stand_in.amountCents).toBeNull();
  });
});

describe("computeCredits: the sharer", () => {
  const sharer = (n: number, rate: number | null = 100) =>
    byRole(computeCredits({ ...base, line: [], sharerId: "s1", sharerSaleNumber: n, rates: { ...rates, sharer: rate } })).sharer;

  it("numbers every sale and pays from the third one on", () => {
    expect(sharer(1)).toMatchObject({ saleNumber: 1, amountCents: null, centsPerCopy: 100 });
    expect(sharer(2)).toMatchObject({ saleNumber: 2, amountCents: null });
    expect(sharer(3)).toMatchObject({ saleNumber: 3, amountCents: 100 });
  });

  it("pays nothing, even from the third sale, until Ray sets the sharer rate", () => {
    expect(sharer(5, null)).toMatchObject({ amountCents: null });
  });

  it("credits the sharer alongside the church line", () => {
    expect(computeCredits({ ...base, sharerId: "s1", sharerSaleNumber: 1 }).map((c) => c.role)).toEqual(["church", "conference", "union", "top", "sharer"]);
  });
});

describe("rates as Ray types them", () => {
  it("reads dollars into cents, and empty as not set", () => {
    expect(parseRate("2.50")).toBe(250);
    expect(parseRate("$0.1")).toBe(10);
    expect(parseRate(" 3 ")).toBe(300);
    expect(parseRate("")).toBeNull();
    expect(parseRate(null)).toBeNull();
    expect(parseRate("100")).toBe(10_000);
  });

  it("accepts a number as well as text, up to $100.00", () => {
    expect(parseRate(2.5)).toBe(250);
    expect(parseRate("100.00")).toBe(10_000);
  });

  it("refuses what is not a rate", () => {
    for (const raw of ["-1", "abc", "2.505", "100.01", "1e3", "1e2", {}, undefined]) expect(parseRate(raw)).toBeUndefined();
  });

});
