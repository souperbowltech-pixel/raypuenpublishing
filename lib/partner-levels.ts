/**
 * The church network's five levels, safe to use in the browser (no server
 * modules). The rules for one record live in lib/partners.ts.
 */

export const PARTNER_LEVELS = ["general_conference", "division", "union", "conference", "church"] as const;
export type PartnerLevel = (typeof PARTNER_LEVELS)[number];

export const LEVEL_LABEL: Record<PartnerLevel, string> = {
  general_conference: "General Conference",
  division: "Division",
  union: "Union",
  conference: "Conference",
  church: "Church or school",
};

/** For headings: "Unions under ...". */
export const LEVEL_PLURAL: Record<PartnerLevel, string> = {
  general_conference: "General Conferences",
  division: "Divisions",
  union: "Unions",
  conference: "Conferences",
  church: "Churches and schools",
};

/** The fields a request can be refused on, named so the form can mark the right input. */
export type PartnerField = "name" | "level" | "parentId" | "countries" | "contactName" | "contactEmail";

/** The level a body must sit under; null for the top. */
export const PARENT_LEVEL: Record<PartnerLevel, PartnerLevel | null> = {
  general_conference: null,
  division: "general_conference",
  union: "division",
  conference: "union",
  church: "conference",
};

/** The level that sits directly under each one; null under a church. */
export const CHILD_LEVEL: Record<PartnerLevel, PartnerLevel | null> = {
  general_conference: "division",
  division: "union",
  union: "conference",
  conference: "church",
  church: null,
};

/** Levels that may stand with nothing above them. */
export function mayStandAlone(level: PartnerLevel): boolean {
  return level === "general_conference" || level === "church";
}

/**
 * Ray's own entries are confirmed. A body that signed itself up through a link
 * is pending until the body above confirms it; only confirmed bodies will earn.
 */
export const PARTNER_STATUSES = ["confirmed", "pending"] as const;
export type PartnerStatus = (typeof PARTNER_STATUSES)[number];

export function isPartnerLevel(value: unknown): value is PartnerLevel {
  return typeof value === "string" && (PARTNER_LEVELS as readonly string[]).includes(value);
}

export interface Partner {
  id: string;
  name: string;
  level: PartnerLevel;
  parentId: string | null;
  countries: string[];
  contactName: string | null;
  contactEmail: string | null;
  createdAt: string;
  childCount: number;
  /** The public handle in the body's sign up link (/join/<code>). Empty only before migration 20261216. */
  code: string;
  status: PartnerStatus;
  /** The sharer who signed this church up through their own link, if any (migration 20261223). */
  broughtInByName?: string | null;
}
