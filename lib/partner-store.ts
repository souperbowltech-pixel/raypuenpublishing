import { supabase } from "@/lib/supabase";
import {
  isPartnerLevel, newPartnerCode, parsePartnerCursor, partnerCursor,
  type Partner, type PartnerFields, type PartnerLevel,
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
}

/** Adds one body. A clash on the random code (about one in 850 billion) is tried once more with a new one. */
export async function createPartner(input: NewPartner): Promise<WriteResult<{ id: string }>> {
  if (!supabase) return { ok: false, reason: "unavailable" };
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await supabase
      .from("partners")
      .insert({
        name: input.name,
        level: input.level,
        parent_id: input.parentId,
        countries: input.countries,
        contact_name: input.contactName,
        contact_email: input.contactEmail,
        code: newPartnerCode(),
      })
      .select("id")
      .single();
    if (!error && data) return { ok: true, id: (data as { id: string }).id };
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
