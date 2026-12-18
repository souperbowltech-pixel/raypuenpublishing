import { supabase } from "@/lib/supabase";
import { CREDIT_ROLES, type Credit, type CreditKind, type CreditRole, type Rates } from "@/lib/sale-credits";

/**
 * Where sale credits and Ray's rates are kept (migration 20261221). Nothing
 * here throws: a read that fails returns null, a write returns false.
 */

export const CREDITS_PAGE_SIZE = 50;

/** Ray's rates per copy, in cents; null for a rate he has not set. Null when they cannot be read. */
export async function getRates(): Promise<Rates | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from("credit_rates").select("role, cents_per_copy");
  if (error) {
    console.error("[credits] rates read failed", error.code, error.message);
    return null;
  }
  const rates = Object.fromEntries(CREDIT_ROLES.map((r) => [r, null])) as Rates;
  for (const row of (data ?? []) as { role: string; cents_per_copy: number | null }[]) {
    if ((CREDIT_ROLES as readonly string[]).includes(row.role)) rates[row.role as CreditRole] = row.cents_per_copy;
  }
  return rates;
}

/** Saves all five rates at once. */
export async function setRates(rates: Rates): Promise<boolean> {
  if (!supabase) return false;
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("credit_rates")
    .upsert(CREDIT_ROLES.map((role) => ({ role, cents_per_copy: rates[role], updated_at: now })), { onConflict: "role" });
  if (error) {
    console.error("[credits] rates save failed", error.code, error.message);
    return false;
  }
  return true;
}

/** How many sales this sharer already has, other than this order. Null when it cannot be read. */
export async function sharerSalesBefore(sharerId: string, stripeSessionId: string): Promise<number | null> {
  if (!supabase) return null;
  const { count, error } = await supabase
    .from("sale_credits")
    .select("id", { count: "exact", head: true })
    .eq("role", "sharer")
    .eq("sharer_id", sharerId)
    .neq("stripe_session_id", stripeSessionId);
  if (error) {
    console.error("[credits] sharer count failed", error.code, error.message);
    return null;
  }
  return count ?? 0;
}

/**
 * Saves an order's credits. One row per order and role: a repeated webhook
 * leaves the first rows as they are.
 */
export async function insertCredits(stripeSessionId: string, country: string | null, credits: Credit[]): Promise<boolean> {
  if (!supabase) return false;
  if (credits.length === 0) return true;
  const { error } = await supabase.from("sale_credits").upsert(
    credits.map((c) => ({
      stripe_session_id: stripeSessionId,
      role: c.role,
      partner_id: c.partnerId,
      sharer_id: c.sharerId,
      copies: c.copies,
      cents_per_copy: c.centsPerCopy,
      amount_cents: c.amountCents,
      sale_number: c.saleNumber,
      country,
    })),
    { onConflict: "stripe_session_id,role", ignoreDuplicates: true }
  );
  if (error) {
    console.error("[credits] save failed", error.code, error.message);
    return false;
  }
  return true;
}

export interface CreditRow {
  id: string;
  createdAt: string;
  role: CreditKind;
  who: string | null;
  copies: number;
  amountCents: number | null;
  saleNumber: number | null;
}

type DbCredit = {
  id: string; created_at: string; role: string; copies: number; amount_cents: number | null; sale_number: number | null;
  partner?: { name: string } | { name: string }[] | null;
  sharer?: { name: string } | { name: string }[] | null;
};
const nameOf = (v: DbCredit["partner"]) => (Array.isArray(v) ? v[0]?.name : v?.name) ?? null;

/** The newest credits, for Ray's admin page. */
export async function recentCredits(): Promise<CreditRow[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("sale_credits")
    .select("id, created_at, role, copies, amount_cents, sale_number, partner:partners!sale_credits_partner_id_fkey(name), sharer:sharers!sale_credits_sharer_id_fkey(name)")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(CREDITS_PAGE_SIZE);
  if (error) {
    console.error("[credits] list failed", error.code, error.message);
    return null;
  }
  return ((data ?? []) as unknown as DbCredit[])
    .filter((r) => (CREDIT_ROLES as readonly string[]).includes(r.role) || r.role === "stand_in")
    .map((r) => ({
      id: r.id, createdAt: r.created_at, role: r.role as CreditKind, who: nameOf(r.partner) ?? nameOf(r.sharer),
      copies: r.copies, amountCents: r.amount_cents, saleNumber: r.sale_number,
    }));
}
