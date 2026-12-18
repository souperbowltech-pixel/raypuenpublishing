import { supabase } from "@/lib/supabase";
import { newPartnerCode } from "@/lib/partners";
import { pageCursor, parsePageCursor } from "@/lib/page-cursor";

/**
 * Where sharers are kept (public.sharers, migration 20261220).
 *
 * A sharer is pending until they confirm their email; only a confirmed
 * sharer's link works. Nothing here throws: a read that fails returns null.
 * Email addresses are never logged.
 */

export const SHARERS_PAGE_SIZE = 50;

export interface Sharer {
  id: string;
  code: string;
  name: string;
  email: string;
  /** The sharer's church, only while it is still a church. */
  churchId: string | null;
  churchName: string | null;
  confirmed: boolean;
  createdAt: string;
}

type Church = { id: string; name: string; level: string } | null;
type DbSharer = {
  id: string; code: string; name: string; email: string; partner_id: string | null;
  confirmed_at: string | null; created_at: string;
  // PostgREST sends a many to one embed as one object; the generated type says a list, so both are read.
  church?: Church | Church[];
};

const COLUMNS = "id, code, name, email, partner_id, confirmed_at, created_at, church:partners!sharers_partner_id_fkey(id, name, level)";

function toSharer(r: DbSharer): Sharer {
  const church = Array.isArray(r.church) ? r.church[0] ?? null : r.church ?? null;
  const isChurch = church !== null && church.level === "church";
  return {
    id: r.id, code: r.code, name: r.name, email: r.email,
    churchId: isChurch ? church.id : null, churchName: isChurch ? church.name : null,
    confirmed: r.confirmed_at !== null, createdAt: r.created_at,
  };
}

export type StartResult =
  | { status: "pending"; sharer: Sharer }
  | { status: "confirmed"; sharer: Sharer };

/**
 * A sign up. A new email is saved as pending with this confirm token. A pending
 * one takes the new name, church and token (so whoever owns the inbox decides
 * the name). A confirmed one is left as it is. Null when it cannot be saved.
 */
export async function startSharer(input: {
  name: string; email: string; partnerId: string | null; tokenHash: string; expiresAt: string;
}): Promise<StartResult | null> {
  if (!supabase) return null;
  const pending = { name: input.name, partner_id: input.partnerId, confirm_token_hash: input.tokenHash, confirm_expires_at: input.expiresAt };
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await supabase
      .from("sharers")
      .insert({ ...pending, code: newPartnerCode(), email: input.email })
      .select(COLUMNS)
      .single();
    if (!error && data) return { status: "pending", sharer: toSharer(data as unknown as DbSharer) };
    if (error?.code !== "23505") {
      console.error("[sharers] register failed", error?.code, error?.message);
      return null;
    }
    if ((error.message ?? "").includes("sharers_email_key")) return again(input.email, pending);
    // Otherwise a clash on the random code (about one in 850 billion): one more try.
  }
  return null;
}

/** The email is already registered: refresh it while pending, leave it when confirmed. */
async function again(email: string, pending: Record<string, unknown>): Promise<StartResult | null> {
  if (!supabase) return null;
  const refreshed = await supabase
    .from("sharers")
    .update(pending)
    .eq("email", email)
    .is("confirmed_at", null)
    .select(COLUMNS);
  if (refreshed.error) {
    console.error("[sharers] refresh failed", refreshed.error.code);
    return null;
  }
  const rows = (refreshed.data ?? []) as unknown as DbSharer[];
  if (rows[0]) return { status: "pending", sharer: toSharer(rows[0]) };

  const existing = await supabase.from("sharers").select(COLUMNS).eq("email", email).maybeSingle();
  if (existing.error || !existing.data) {
    console.error("[sharers] lookup after clash failed", existing.error?.code);
    return null;
  }
  return { status: "confirmed", sharer: toSharer(existing.data as unknown as DbSharer) };
}

/**
 * Confirms the sharer this token belongs to, in one conditional write that
 * also clears the token. "missing" when the token is unknown, used or expired.
 */
export async function confirmSharer(tokenHash: string): Promise<Sharer | "missing" | null> {
  if (!supabase) return null;
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("sharers")
    .update({ confirmed_at: now, confirm_token_hash: null, confirm_expires_at: null })
    .eq("confirm_token_hash", tokenHash)
    .is("confirmed_at", null)
    .gt("confirm_expires_at", now)
    .select(COLUMNS);
  if (error) {
    console.error("[sharers] confirm failed", error.code, error.message);
    return null;
  }
  const rows = (data ?? []) as unknown as DbSharer[];
  return rows[0] ? toSharer(rows[0]) : "missing";
}

/** The confirmed sharer whose code this is. "missing" when none has it; null when it cannot be read. */
export async function sharerByCode(code: string): Promise<Sharer | "missing" | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from("sharers").select(COLUMNS).eq("code", code).not("confirmed_at", "is", null).maybeSingle();
  if (error) {
    console.error("[sharers] code lookup failed", error.code, error.message);
    return null;
  }
  return data ? toSharer(data as unknown as DbSharer) : "missing";
}

export interface SharerRow extends Sharer {
  families: number;
  /** Churches signed up through their church link (N9). */
  churches: number;
}

/** One admin page of confirmed sharers, newest first, with their church and how many families they sent. */
export async function listSharers(cursor?: string): Promise<{ rows: SharerRow[]; next: string | null } | null> {
  if (!supabase) return null;
  let query = supabase
    .from("sharers")
    .select(`${COLUMNS}, families:campaign_votes!campaign_votes_sharer_id_fkey(count), churches:partners!partners_brought_in_by_fkey(count)`)
    .not("confirmed_at", "is", null)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(SHARERS_PAGE_SIZE + 1);
  const after = parsePageCursor(cursor);
  if (after) query = query.or(`created_at.lt."${after.createdAt}",and(created_at.eq."${after.createdAt}",id.lt.${after.id})`);
  const { data, error } = await query;
  if (error) {
    console.error("[sharers] list failed", error.code, error.message);
    return null;
  }
  const raw = (data ?? []) as unknown as (DbSharer & { families: { count: number }[] | null; churches: { count: number }[] | null })[];
  const page = raw.slice(0, SHARERS_PAGE_SIZE);
  const last = page[page.length - 1];
  return {
    rows: page.map((r) => ({ ...toSharer(r), families: r.families?.[0]?.count ?? 0, churches: r.churches?.[0]?.count ?? 0 })),
    next: raw.length > SHARERS_PAGE_SIZE && last ? pageCursor({ createdAt: last.created_at, id: last.id }) : null,
  };
}
