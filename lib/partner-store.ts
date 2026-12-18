import { supabase } from "@/lib/supabase";
import {
  isPartnerLevel, newPartnerCode, parsePartnerCursor, partnerCursor,
  type Partner, type PartnerFields, type PartnerLevel, type PartnerStatus,
} from "@/lib/partners";

/**
 * Where the church network is kept (public.partners, migration 20261214).
 *
 * Nothing here throws: a read that fails returns null so the page can say so,
 * and a write returns a reason the admin route turns into a plain message.
 * Contact emails are never logged.
 */

/** One admin page. Ray reads these by eye; a Conference rarely has more. */
export const PARTNERS_PAGE_SIZE = 50;
/** Search answers, enough to find one body by part of its name. */
export const SEARCH_LIMIT = 20;

type DbPartner = {
  id: string;
  name: string;
  level: string;
  parent_id: string | null;
  countries: string[] | null;
  contact_name: string | null;
  contact_email: string | null;
  created_at: string;
  child_count: number | string | null;
  // Missing until migration 20261216 is run.
  code?: string | null;
  status?: string | null;
  // Missing until migration 20261223 is run.
  brought_in_by_name?: string | null;
};

function toPartner(row: DbPartner): Partner | null {
  if (!isPartnerLevel(row.level)) return null;
  return {
    id: row.id,
    name: row.name,
    level: row.level,
    parentId: row.parent_id,
    countries: row.countries ?? [],
    contactName: row.contact_name,
    contactEmail: row.contact_email,
    createdAt: row.created_at,
    childCount: Number(row.child_count ?? 0),
    code: row.code ?? "",
    status: row.status === "pending" ? "pending" : "confirmed",
    broughtInByName: row.brought_in_by_name ?? null,
  };
}

function toPartners(rows: unknown): Partner[] {
  return ((rows || []) as DbPartner[]).map(toPartner).filter((p): p is Partner => p !== null);
}

export interface PartnerPage {
  rows: Partner[];
  /** Where the next page starts, when this one is full. */
  next: string | null;
}

/**
 * One page of the bodies directly under `parentId` (null: the ones with
 * nothing above them), by name, each with its count of bodies under it.
 */
export async function listPartners(parentId: string | null, cursor?: string): Promise<PartnerPage | null> {
  if (!supabase) return null;
  const after = parsePartnerCursor(cursor);
  const { data, error } = await supabase.rpc("list_partners", {
    p_parent: parentId,
    p_after_name: after?.name ?? null,
    p_after_id: after?.id ?? null,
    p_limit: PARTNERS_PAGE_SIZE,
  });
  if (error) {
    console.error("[partners] list failed", error.code, error.message);
    return null;
  }
  const raw = (data || []) as (DbPartner & { sort_name: string })[];
  const last = raw[raw.length - 1];
  return {
    rows: toPartners(raw),
    next: raw.length === PARTNERS_PAGE_SIZE && last ? partnerCursor({ sortName: last.sort_name, id: last.id }) : null,
  };
}

/** A body and the line above it, top first, the body itself last. Empty when it does not exist. */
export async function partnerLine(id: string): Promise<Partner[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("partner_line", { p_id: id });
  if (error) {
    console.error("[partners] line failed", error.code, error.message);
    return null;
  }
  return toPartners(data);
}

export interface PartnerHit {
  id: string;
  name: string;
  level: PartnerLevel;
}

/** LIKE wildcards in what Ray typed are matched as themselves. PostgREST also reads * as a wildcard. */
export function likePattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, (c) => `\\${c}`).replace(/\*/g, "")}%`;
}

/** Bodies whose name contains `query`, optionally of one level only. */
export async function searchPartners(query: string, level?: PartnerLevel): Promise<PartnerHit[] | null> {
  if (!supabase) return null;
  const text = query.replace(/\s+/g, " ").trim().slice(0, 120);
  if (!text) return [];
  let request = supabase.from("partners").select("id, name, level").ilike("name", likePattern(text));
  if (level) request = request.eq("level", level);
  const { data, error } = await request.order("name", { ascending: true }).limit(SEARCH_LIMIT);
  if (error) {
    console.error("[partners] search failed", error.code, error.message);
    return null;
  }
  return ((data || []) as { id: string; name: string; level: string }[])
    .filter((r): r is PartnerHit => isPartnerLevel(r.level));
}

/** The level of one body, to check an edit against. Null when it cannot be read, "missing" when it does not exist. */
export async function partnerLevel(id: string): Promise<PartnerLevel | "missing" | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from("partners").select("level").eq("id", id).maybeSingle();
  if (error) {
    console.error("[partners] read failed", error.code, error.message);
    return null;
  }
  const level = (data as { level?: string } | null)?.level;
  return isPartnerLevel(level) ? level : "missing";
}

/**
 * The owner of a sign up link: enough to say what registers through it, and
 * where to ask for the confirm. The contact stays on the server: no page or
 * answer ever shows it.
 */
export interface LinkOwner {
  id: string;
  name: string;
  level: PartnerLevel;
  status: PartnerStatus;
  contactEmail: string | null;
}

/** The body whose code this is. "missing" when no body has it; null when the database cannot be read. */
export async function partnerByCode(code: string): Promise<LinkOwner | "missing" | null> {
  if (!supabase) return null;
  // Asking for status also means that, before migration 20261216, the page says
  // "unavailable" instead of offering a form whose every sign up would fail.
  const { data, error } = await supabase
    .from("partners")
    // confirmed_at is asked for only so that, before migration 20261218, the page
    // says "unavailable" instead of a form whose every sign up would fail.
    .select("id, name, level, status, contact_email, confirmed_at")
    .eq("code", code)
    .maybeSingle();
  if (error) {
    console.error("[partners] code lookup failed", error.code, error.message);
    return null;
  }
  const row = data as { id: string; name: string; level: string; status: string; contact_email: string | null } | null;
  if (!row) return "missing";
  if (!isPartnerLevel(row.level)) return null;
  return {
    id: row.id,
    name: row.name,
    level: row.level,
    status: row.status === "pending" ? "pending" : "confirmed",
    contactEmail: row.contact_email,
  };
}

/** A pending sign up as its confirm page shows it. */
export interface PendingSignup {
  name: string;
  level: PartnerLevel;
  parentName: string | null;
}

/**
 * The pending body a confirm token belongs to. "missing" when the token is
 * unknown, already used or expired; null when the database cannot be read.
 */
export async function pendingByToken(tokenHash: string): Promise<PendingSignup | "missing" | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("partners")
    .select("name, level, parent_id")
    .eq("confirm_token_hash", tokenHash)
    .eq("status", "pending")
    .gt("confirm_expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) {
    console.error("[partners] confirm lookup failed", error.code, error.message);
    return null;
  }
  const row = data as { name: string; level: string; parent_id: string | null } | null;
  if (!row) return "missing";
  if (!isPartnerLevel(row.level)) return null;
  if (!row.parent_id) return { name: row.name, level: row.level, parentName: null };

  const parent = await supabase.from("partners").select("name").eq("id", row.parent_id).maybeSingle();
  if (parent.error) {
    console.error("[partners] confirm lookup failed", parent.error.code, parent.error.message);
    return null;
  }
  return { name: row.name, level: row.level, parentName: (parent.data as { name?: string } | null)?.name ?? null };
}

/** How many churches already carry this name, anywhere in the network, for Ray's notice. Null when it cannot be read. */
export async function churchesNamed(name: string): Promise<number | null> {
  if (!supabase) return null;
  const { count, error } = await supabase
    .from("partners")
    .select("id", { count: "exact", head: true })
    .eq("level", "church")
    // The whole name, letter case aside: no wildcards around it. PostgREST reads * as a
    // wildcard and cannot escape it, so a * is dropped (a near miss is still shown to Ray).
    .ilike("name", name.trim().replace(/[\\%_]/g, (c) => `\\${c}`).replace(/\*/g, ""));
  if (error) {
    console.error("[partners] name count failed", error.code, error.message);
    return null;
  }
  return count ?? 0;
}

/**
 * The confirmed sharer who brought this church in, as the one who stands in
 * for its missing Conference. "none" when nobody did (or that sharer is gone
 * or unconfirmed); null when it cannot be read.
 */
export async function standInFor(churchId: string): Promise<{ sharerId: string; email: string } | "none" | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("partners")
    .select("brought_in_by, sharer:sharers!partners_brought_in_by_fkey(id, email, confirmed_at)")
    .eq("id", churchId)
    .maybeSingle();
  if (error) {
    // Before migration 20261223 the column and its link are missing: nobody brought it in.
    if (error.code === "42703" || error.code === "PGRST200") {
      console.warn("[partners] brought_in_by not there yet; no stand-in");
      return "none";
    }
    console.error("[partners] stand-in lookup failed", error.code, error.message);
    return null;
  }
  type S = { id: string; email: string; confirmed_at: string | null };
  const raw = (data as { sharer?: S | S[] | null } | null)?.sharer ?? null;
  const sharer = Array.isArray(raw) ? raw[0] ?? null : raw;
  return sharer && sharer.confirmed_at ? { sharerId: sharer.id, email: sharer.email } : "none";
}

/** "already" only for Ray's button: a used token is cleared, so it reads as missing. */
export type ConfirmResult = "confirmed" | "already" | "missing" | "unavailable";

/**
 * Confirms a pending body by its confirm token (the email) or its id (Ray).
 * One conditional update, so two clicks at once confirm it once, and the token
 * is cleared in the same write.
 */
export async function confirmPartner(by: { tokenHash: string } | { id: string }): Promise<ConfirmResult> {
  if (!supabase) return "unavailable";
  const now = new Date().toISOString();
  let query = supabase
    .from("partners")
    .update({ status: "confirmed", confirmed_at: now, confirm_token_hash: null, confirm_expires_at: null })
    .eq("status", "pending");
  query = "tokenHash" in by
    ? query.eq("confirm_token_hash", by.tokenHash).gt("confirm_expires_at", now)
    : query.eq("id", by.id);
  const { data, error } = await query.select("id");
  if (error) {
    console.error("[partners] confirm failed", error.code, error.message);
    return "unavailable";
  }
  if (Array.isArray(data) && data.length > 0) return "confirmed";
  if ("tokenHash" in by) return "missing";

  const level = await partnerLevel(by.id);
  if (level === null) return "unavailable";
  return level === "missing" ? "missing" : "already";
}

export type WriteFailure = "duplicate" | "parent-level" | "parent-missing" | "has-children" | "not-found" | "unavailable" | "error";
export type WriteResult<T = object> = ({ ok: true } & T) | { ok: false; reason: WriteFailure };

type DbError = { code?: string; message?: string } | null;

/** The database's refusal, in the admin route's terms. `deleting` decides what a foreign key error means. */
function failure(error: NonNullable<DbError>, deleting = false): WriteFailure {
  const message = error.message ?? "";
  if (error.code === "23505") return "duplicate";
  if (error.code === "23503") return deleting ? "has-children" : "parent-missing";
  if (error.code === "P0001" && message.includes("partner_parent_level")) return "parent-level";
  // Table or function not there yet (migration not run), or PostgREST's schema cache missing it.
  if (error.code === "42P01" || error.code === "42883" || error.code?.startsWith("PGRST2")) return "unavailable";
  return "error";
}

const isCodeClash = (error: NonNullable<DbError>) => error.code === "23505" && (error.message ?? "").includes("partners_code_key");

export interface NewPartner extends PartnerFields {
  level: PartnerLevel;
  parentId: string | null;
  /** Ray's entries are confirmed (the default); a sign up through a link is pending. */
  status?: PartnerStatus;
  /** A pending sign up's confirm link: the token's hash and when it stops working. */
  confirm?: { tokenHash: string; expiresAt: string };
  /** The sharer who signed this church up through their own link. */
  broughtInBy?: string;
}

/** Adds one body. A clash on the random code (about one in 850 billion) is tried once more with a new one. */
export async function createPartner(input: NewPartner): Promise<WriteResult<{ id: string; code: string }>> {
  if (!supabase) return { ok: false, reason: "unavailable" };
  for (let attempt = 0; attempt < 2; attempt++) {
    const code = newPartnerCode();
    const row: Record<string, unknown> = {
      name: input.name,
      level: input.level,
      parent_id: input.parentId,
      countries: input.countries,
      contact_name: input.contactName,
      contact_email: input.contactEmail,
      code,
    };
    // Left out for Ray's own entries, so adding by hand keeps working before migration 20261216.
    if (input.broughtInBy) row.brought_in_by = input.broughtInBy;
    if (input.status === "pending") {
      row.status = "pending";
      if (input.confirm) {
        row.confirm_token_hash = input.confirm.tokenHash;
        row.confirm_expires_at = input.confirm.expiresAt;
      }
    }
    const { data, error } = await supabase.from("partners").insert(row).select("id").single();
    if (!error && data) return { ok: true, id: (data as { id: string }).id, code };
    if (error && isCodeClash(error) && attempt === 0) continue;
    if (error) {
      console.error("[partners] create failed", error.code, error.message);
      // A second code clash is not a duplicate name, so it must not be reported as one.
      return { ok: false, reason: isCodeClash(error) ? "error" : failure(error) };
    }
  }
  return { ok: false, reason: "error" };
}

/** Changes name, contact, countries and the body above. The level never changes. */
export async function updatePartner(id: string, fields: PartnerFields, parentId: string | null): Promise<WriteResult> {
  if (!supabase) return { ok: false, reason: "unavailable" };
  const { data, error } = await supabase
    .from("partners")
    .update({
      name: fields.name,
      countries: fields.countries,
      contact_name: fields.contactName,
      contact_email: fields.contactEmail,
      parent_id: parentId,
    })
    .eq("id", id)
    .select("id");
  if (error) {
    console.error("[partners] update failed", error.code, error.message);
    return { ok: false, reason: failure(error) };
  }
  return Array.isArray(data) && data.length > 0 ? { ok: true } : { ok: false, reason: "not-found" };
}

/** Removes a body with nothing under it. The foreign key refuses one that still has bodies under it. */
export async function deletePartner(id: string): Promise<WriteResult> {
  if (!supabase) return { ok: false, reason: "unavailable" };
  const { data, error } = await supabase.from("partners").delete().eq("id", id).select("id");
  if (error) {
    console.error("[partners] delete failed", error.code, error.message);
    return { ok: false, reason: failure(error, true) };
  }
  return Array.isArray(data) && data.length > 0 ? { ok: true } : { ok: false, reason: "not-found" };
}
