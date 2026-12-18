import { describe, it, expect } from "vitest";
import { displayName, kindLabel, laMonthOf, parseMonth, shiftMonth, statementCsv, usd, type StatementRow } from "@/lib/statements";

const row = (over: Partial<StatementRow> = {}): StatementRow => ({
  kind: "church", partnerId: "c1", sharerId: null, name: "Grace Church", email: "office@grace.example",
  orders: 2, books: 3, owedCents: 750, unpricedBooks: 0, ...over,
});

describe("months, in Los Angeles", () => {
  const now = new Date("2026-12-18T12:00:00Z");

  it("reads a month and gives its Los Angeles bounds, winter and summer", () => {
    expect(parseMonth("2026-12", now)).toEqual({ month: "2026-12", from: "2026-12-01T08:00:00.000Z", to: "2027-01-01T08:00:00.000Z" });
    // Summer time: LA is seven hours behind.
    expect(parseMonth("2026-07", now)).toEqual({ month: "2026-07", from: "2026-07-01T07:00:00.000Z", to: "2026-08-01T07:00:00.000Z" });
  });

  it("gets the bounds right across the clock changes and the year end", () => {
    expect(parseMonth("2026-11", now)).toMatchObject({ from: "2026-11-01T07:00:00.000Z", to: "2026-12-01T08:00:00.000Z" });
    expect(parseMonth("2026-03", now)).toMatchObject({ from: "2026-03-01T08:00:00.000Z", to: "2026-04-01T07:00:00.000Z" });
    expect(parseMonth("2026-01", now)).toMatchObject({ month: "2026-01", to: "2026-02-01T08:00:00.000Z" });
    expect(laMonthOf(new Date("2027-01-01T07:59:59Z"))).toBe("2026-12");
  });

  it("falls back to this month for anything malformed or still to come", () => {
    expect(parseMonth(["2026-11", "2026-10"], now).month).toBe("2026-12");
    for (const raw of [undefined, "", "2026-13", "2026-1", "next", "2027-01", "2025-12"]) expect(parseMonth(raw, now).month).toBe("2026-12");
  });

  it("counts a sale just after UTC midnight on the 1st as the month before, as Ray's calendar does", () => {
    expect(laMonthOf(new Date("2026-12-01T07:59:00Z"))).toBe("2026-11");
    expect(laMonthOf(new Date("2026-12-01T08:00:00Z"))).toBe("2026-12");
  });

  it("steps to the month before and after, across the year", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-06", 1)).toBe("2026-07");
  });
});

describe("the statement as Ray reads it", () => {
  it("names each kind, and a removed body or sharer as removed", () => {
    expect(kindLabel("conference")).toBe("Conference");
    expect(kindLabel("sharer")).toBe("Sharer");
    expect(kindLabel("removed")).toBe("Removed body");
    expect(kindLabel("stand_in")).toBe("Sharer, standing in for a Conference");
    expect(displayName(row({ name: null, kind: "stand_in" }))).toBe("Removed sharer");
    expect(displayName(row({ name: null, kind: "sharer" }))).toBe("Removed sharer");
    expect(displayName(row({ name: null, kind: "removed" }))).toBe("Removed body");
    expect(usd(750)).toBe("7.50");
  });

  it("makes a CSV with a BOM, every column, and formulas defused", () => {
    const csv = statementCsv([row(), row({ name: "=HYPERLINK(1)", kind: "sharer", partnerId: null, sharerId: "s1", email: null, owedCents: 0, unpricedBooks: 2 })], "2026-12");
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe('"Name","Kind","Contact email","Orders","Books","Owed (USD)","Books with no amount yet","Month"');
    expect(lines[1]).toBe('"Grace Church","Church or school","office@grace.example","2","3","7.50","0","2026-12"');
    expect(lines[2]).toContain(`"'=HYPERLINK(1)"`);
    expect(lines[2]).toContain('"Sharer"');
    expect(lines[3]).toBe('"Total","","","","","7.50","","2026-12"');
    expect(csv).toContain("Amounts are before refunds");
    expect(csv).not.toContain("still running");
  });

  it("says a running month's amounts are so far, and keeps a header and total with no rows", () => {
    const csv = statementCsv([], "2026-12", true);
    expect(csv).toContain('"Total","","","","","0.00"');
    expect(csv).toContain("still running");
  });
});
