import { getRates, insertCredits, sharerSalesBefore } from "@/lib/credit-store";
import { parseJoinCode } from "@/lib/partner-signup";
import { partnerByCode, partnerLine, standInFor } from "@/lib/partner-store";
import { computeCredits } from "@/lib/sale-credits";
import { sharerByCode } from "@/lib/sharer-store";

/** The part of a paid Stripe Checkout session that crediting reads. */
export interface PaidSession {
  id: string;
  customer_details?: { email?: string | null } | null;
  customer_email?: string | null;
  metadata?: Record<string, string | undefined> | null;
  collected_information?: { shipping_details?: { address?: { country?: string | null } | null } | null } | null;
  shipping_details?: { address?: { country?: string | null } | null } | null;
}

/**
 * "failed" is a lookup or save that a retry can fix (Stripe is asked to retry;
 * every step is idempotent). "invalid" is an order that can never be credited.
 */
export type CreditOutcome = "credited" | "nobody" | "failed" | "invalid";

/**
 * Credits one paid book order to the church line and the sharer whose links
 * the family followed (their codes ride in the session's metadata, put there
 * at checkout). Each code is looked up again. Never throws: the order is
 * already saved; a "failed" answer makes the webhook ask Stripe to retry.
 */
export async function creditSale(session: PaidSession): Promise<CreditOutcome> {
  try {
    const meta = session.metadata ?? {};
    const churchCode = parseJoinCode(meta.church_code ?? "");
    const sharerCode = parseJoinCode(meta.sharer_code ?? "");
    if (!churchCode && !sharerCode) return "nobody";

    const copies = Number(meta.quantity);
    if (!Number.isInteger(copies) || copies < 1 || copies > 1000) return "invalid";
    const rawCountry = (session.collected_information?.shipping_details ?? session.shipping_details)?.address?.country ?? null;
    const country = rawCountry && /^[A-Za-z]{2}$/.test(rawCountry) ? rawCountry.toUpperCase() : null;

    const [church, sharer, rates] = await Promise.all([
      churchCode ? partnerByCode(churchCode) : null,
      sharerCode ? sharerByCode(sharerCode) : null,
      getRates(),
    ]);
    // An outage on a lookup the family needs: report it rather than credit the wrong body.
    if ((churchCode && church === null) || (sharerCode && sharer === null) || !rates) return "failed";

    // A sharer buying through their own link earns nothing on it.
    const buyer = (session.customer_details?.email ?? session.customer_email ?? "").trim().toLowerCase();
    const found = sharer && sharer !== "missing" && sharer.email !== buyer ? sharer : null;
    // The family's own church link decides its church. A link that names no
    // church (removed, or never one) counts as none, so the sharer's church is used.
    const ownChurch = church && church !== "missing" && church.level === "church" ? church.id : null;
    const churchId = ownChurch ?? found?.churchId ?? null;

    const line = churchId ? await partnerLine(churchId) : [];
    if (line === null) return "failed";
    // A confirmed church with no Conference above it: the sharer who brought it in stands in.
    const own = line[line.length - 1];
    const needsStandIn = churchId !== null && own?.level === "church" && own.status === "confirmed" && !line.some((p) => p.level === "conference");
    const standIn = needsStandIn ? await standInFor(churchId) : "none";
    if (standIn === null) return "failed";
    // One sale pays one sharer once: a sharer already paid a commission on it
    // (the family used their own link) does not also stand in (Ray, 18 Dec).
    const standInSharerId = standIn !== "none" && standIn.email !== buyer && standIn.sharerId !== found?.id ? standIn.sharerId : null;
    const before = found ? await sharerSalesBefore(found.id, session.id) : 0;
    if (before === null) return "failed";

    const credits = computeCredits({
      line, country, copies, rates, sharerId: found?.id ?? null, sharerSaleNumber: found ? before + 1 : null, standInSharerId,
    });
    if (credits.length === 0) return "nobody";
    return (await insertCredits(session.id, country, credits)) ? "credited" : "failed";
  } catch (err) {
    console.error("[credits] crediting threw", err instanceof Error ? err.message : "");
    return "failed";
  }
}
