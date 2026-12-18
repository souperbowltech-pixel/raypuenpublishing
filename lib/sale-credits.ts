import type { Partner } from "@/lib/partner-levels";

/**
 * Who earns what on one paid book order. Pure: the rules live here, the
 * database and Stripe stay outside.
 *
 * - The church line: the church, its Conference and its Union, each if
 *   confirmed, plus exactly one top share: the Division when the order ships
 *   to one of its countries, otherwise the GC. A level that is missing or
 *   pending earns nothing; its share stays with the company.
 * - The sharer: every sale is numbered; it is paid from the third sale on.
 * - A sharer who brought in a church with no Conference above it stands in
 *   for that Conference on the church's sales, at the Conference rate
 *   (Huzaifah, 18 Dec: Conference only; the Union and top shares stay with
 *   the company). The caller never names the same sharer for both.
 * - Amounts are per copy at the rate in force now. An empty rate records the
 *   credit without an amount.
 */

export const CREDIT_ROLES = ["church", "conference", "union", "top", "sharer"] as const;
export type CreditRole = typeof CREDIT_ROLES[number];
export type Rates = Record<CreditRole, number | null>;
/** What a credit can be: a rate's role, or a sharer standing in for a Conference (paid at its rate). */
export type CreditKind = CreditRole | "stand_in";

/** Ray, 18 Dec: two qualifying sales, commission from the third. */
export const SHARER_PAID_FROM_SALE = 3;

export interface Credit {
  role: CreditKind;
  partnerId: string | null;
  sharerId: string | null;
  copies: number;
  centsPerCopy: number | null;
  amountCents: number | null;
  saleNumber: number | null;
}

export function computeCredits(input: {
  /** The family's church and the bodies above it, top first, as partnerLine returns it. Empty for none. */
  line: Partner[];
  /** Two-letter shipping country, upper case, or null when unknown. */
  country: string | null;
  copies: number;
  rates: Rates;
  sharerId: string | null;
  /** This sale's number among the sharer's sales, counting this one. */
  sharerSaleNumber: number | null;
  /** The confirmed sharer who brought the church in, when it has no Conference above it. */
  standInSharerId?: string | null;
}): Credit[] {
  const credits: Credit[] = [];
  const at = (rate: number | null) => (rate === null ? null : rate * input.copies);
  const confirmed = (level: Partner["level"]) =>
    input.line.find((p) => p.level === level && p.status === "confirmed") ?? null;

  const church = input.line.length > 0 && input.line[input.line.length - 1].level === "church"
    ? input.line[input.line.length - 1]
    : null;
  if (church && church.status === "confirmed") {
    const body = (role: CreditRole, partner: Partner | null) => {
      if (partner) credits.push({ role, partnerId: partner.id, sharerId: null, copies: input.copies, centsPerCopy: input.rates[role], amountCents: at(input.rates[role]), saleNumber: null });
    };
    body("church", church);
    body("conference", confirmed("conference"));
    // Only a church with no Conference in its line at all: a pending Conference
    // is still its Conference, and its share stays with the company.
    if (input.standInSharerId && !input.line.some((p) => p.level === "conference")) {
      credits.push({
        role: "stand_in", partnerId: null, sharerId: input.standInSharerId, copies: input.copies,
        centsPerCopy: input.rates.conference, amountCents: at(input.rates.conference), saleNumber: null,
      });
    }
    body("union", confirmed("union"));
    // The Division's own countries are its share whether or not it is confirmed:
    // a pending Division's share stays with the company and never moves to the GC.
    const division = input.line.find((p) => p.level === "division") ?? null;
    const inDivision = division !== null && input.country !== null && division.countries.includes(input.country);
    if (inDivision) body("top", division.status === "confirmed" ? division : null);
    else body("top", confirmed("general_conference"));
  }

  if (input.sharerId && input.sharerSaleNumber !== null) {
    const paid = input.sharerSaleNumber >= SHARER_PAID_FROM_SALE;
    credits.push({
      role: "sharer", partnerId: null, sharerId: input.sharerId, copies: input.copies,
      centsPerCopy: input.rates.sharer, amountCents: paid ? at(input.rates.sharer) : null, saleNumber: input.sharerSaleNumber,
    });
  }
  return credits;
}

/** A rate as typed by Ray in dollars ("2.50", "0.1", "" for none), as cents. Undefined when it is not a rate. */
export function parseRate(raw: unknown): number | null | undefined {
  if (raw === null || raw === "") return null;
  if (typeof raw !== "string" && typeof raw !== "number") return undefined;
  const text = String(raw).trim().replace(/^\$/, "");
  if (text === "") return null;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return undefined;
  const cents = Math.round(Number(text) * 100);
  return cents <= 10_000 ? cents : undefined;
}
