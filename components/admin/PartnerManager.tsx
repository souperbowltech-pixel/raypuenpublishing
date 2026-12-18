"use client";

import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Spinner } from "@/components/ui/Spinner";
import { getSiteOrigin } from "@/lib/site";
import { churchUrl, handbillUrl } from "@/lib/church-link";
import {
  CHILD_LEVEL, LEVEL_LABEL, LEVEL_PLURAL, PARENT_LEVEL, type Partner, type PartnerField as Field, type PartnerLevel,
} from "@/lib/partner-levels";

type Problem = { field: Field | null; message: string } | null;
type Hit = { id: string; name: string; level: PartnerLevel };

const FIELDS: Field[] = ["name", "level", "parentId", "countries", "contactName", "contactEmail"];
const NETWORK_ERROR = "Could not reach the site. Please check the connection and try again.";

async function postJson(body: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const res = await fetch("/api/admin/partners", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, data };
}

function problemFrom(data: Record<string, unknown>, fallback: string): NonNullable<Problem> {
  const field = FIELDS.find((f) => f === data.field) ?? null;
  return { field, message: typeof data.error === "string" ? data.error : fallback };
}

const labelClass = "mb-1 block text-xs font-bold uppercase tracking-wider text-ink-soft";

/**
 * A body's own sign up link, to hand to the bodies one level down. A church's
 * code is its family link instead (FamilyLink), so a church shows none here.
 */
function JoinLink({ row }: { row: Partner }) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const below = CHILD_LEVEL[row.level];
  if (!row.code || !below) return null;
  const link = `${getSiteOrigin()}/join/${row.code}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-ink-soft">Sign up link for {LEVEL_PLURAL[below]}:</span>
      <span className="break-all font-mono text-ink">{link}</span>
      <button type="button" onClick={copy} className="btn-secondary min-h-11" aria-label={`Copy the sign up link of ${row.name}`}>
        Copy
      </button>
      <span aria-live="polite" className="text-ink-soft">
        {copied === "yes" ? "Copied." : copied === "failed" ? "Could not copy; select the link instead." : ""}
      </span>
    </div>
  );
}

/** A church's own link for its families, and its handbill in each print form. */
function FamilyLink({ row }: { row: Partner }) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  if (!row.code || row.level !== "church") return null;
  const link = churchUrl(row.code);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  }
  const handbills: [string, string][] = [
    ["Colour", handbillUrl(row.code, "single", "color")],
    ["Black and white", handbillUrl(row.code, "single", "bw")],
    ["Two per page, colour", handbillUrl(row.code, "two-up", "color")],
    ["Two per page, black and white", handbillUrl(row.code, "two-up", "bw")],
  ];
  return (
    <div className="mt-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-ink-soft">Family link:</span>
        <span className="break-all font-mono text-ink">{link}</span>
        <button type="button" onClick={copy} className="btn-secondary min-h-11" aria-label={`Copy the family link of ${row.name}`}>
          Copy
        </button>
        <span aria-live="polite" className="text-ink-soft">
          {copied === "yes" ? "Copied." : copied === "failed" ? "Could not copy; select the link instead." : ""}
        </span>
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-ink-soft">Handbill{row.status === "pending" ? " (ready once confirmed)" : ""}:</span>
        {handbills.map(([label, href]) => (
          <a key={label} href={href} className="inline-flex min-h-11 items-center font-semibold text-ink underline"
            aria-label={`Download the ${label.toLowerCase()} handbill of ${row.name}`}>
            {label}
          </a>
        ))}
      </p>
    </div>
  );
}

/** Ray's one click confirm of a pending body. Already confirmed or removed meanwhile just refreshes the list. */
function ConfirmPending({ row }: { row: Partner }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const sending = useRef(false);

  async function confirm() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    try {
      const { ok, status, data } = await postJson({ action: "confirm", id: row.id });
      if (ok || status === 404) router.refresh();
      else setProblem(typeof data.error === "string" && data.error ? data.error : "That could not be confirmed. Please try again.");
    } catch {
      setProblem(NETWORK_ERROR);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" onClick={confirm} disabled={busy} className="btn-primary min-h-11" aria-label={`Confirm ${row.name}`}>
        {busy ? <><Spinner /> Confirming</> : "Confirm"}
      </button>
      {problem && <p role="alert" className="basis-full text-sm font-semibold text-clay-dark">{problem}</p>}
    </>
  );
}

/** Name, contact and (for a Division) countries: the same inputs when adding and editing. */
function DetailInputs({ prefix, level, values, problem }: {
  prefix: string;
  level: PartnerLevel;
  values: { name: string; contactName: string; contactEmail: string; countries: string };
  problem: Problem;
}) {
  const invalid = (field: Field) =>
    problem?.field === field ? { "aria-invalid": true as const, "aria-describedby": `${prefix}-error` } : {};
  return (
    <>
      <div className="sm:col-span-2">
        <label htmlFor={`${prefix}-name`} className={labelClass}>Name</label>
        <input id={`${prefix}-name`} name="name" type="text" maxLength={120} autoComplete="off" required
          defaultValue={values.name} {...invalid("name")} className="input min-h-11 text-sm" />
      </div>
      <div>
        <label htmlFor={`${prefix}-contact`} className={labelClass}>Contact person (optional)</label>
        <input id={`${prefix}-contact`} name="contactName" type="text" maxLength={100} autoComplete="off"
          defaultValue={values.contactName} {...invalid("contactName")} className="input min-h-11 text-sm" />
      </div>
      <div>
        <label htmlFor={`${prefix}-email`} className={labelClass}>Contact email (optional)</label>
        <input id={`${prefix}-email`} name="contactEmail" type="email" autoComplete="off"
          defaultValue={values.contactEmail} {...invalid("contactEmail")} className="input min-h-11 text-sm" />
      </div>
      {level === "division" && (
        <div className="sm:col-span-2">
          <label htmlFor={`${prefix}-countries`} className={labelClass}>Countries (two-letter codes, for example US, CA)</label>
          <input id={`${prefix}-countries`} name="countries" type="text" autoComplete="off"
            defaultValue={values.countries} {...invalid("countries")} className="input min-h-11 text-sm" />
        </div>
      )}
    </>
  );
}

function detailsFrom(form: HTMLFormElement) {
  const value = (name: string) => String(new FormData(form).get(name) ?? "");
  return { name: value("name"), contactName: value("contactName"), contactEmail: value("contactEmail"), countries: value("countries") };
}

/** Edit one row: details, the body it sits under, and removal when nothing is under it. */
function EditRow({ row, onDone }: { row: Partner; onDone: () => void }) {
  const router = useRouter();
  const [problem, setProblem] = useState<Problem>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [searching, setSearching] = useState(false);
  // undefined: keep where it is now. null: no body above (a church only).
  const [moveTo, setMoveTo] = useState<string | null | undefined>(undefined);
  const sending = useRef(false);
  const above = PARENT_LEVEL[row.level];
  const prefix = `pe-${row.id}`;

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    try {
      const parentId = moveTo === undefined ? row.parentId : moveTo;
      const { ok, data } = await postJson({ action: "update", id: row.id, parentId, ...detailsFrom(event.currentTarget) });
      if (ok) {
        onDone();
        router.refresh();
      } else setProblem(problemFrom(data, "That could not be saved. Please try again."));
    } catch {
      setProblem({ field: null, message: NETWORK_ERROR });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function find() {
    if (!above || !query.trim()) return;
    setSearching(true);
    setProblem(null);
    try {
      const { ok, data } = await postJson({ action: "search", query, level: above });
      if (ok && Array.isArray(data.hits)) {
        // A choice from the earlier answers may not be on screen any more, so it is dropped.
        setMoveTo(undefined);
        setHits((data.hits as Hit[]).filter((h) => h.id !== row.parentId));
      }
      else setProblem(problemFrom(data, "The search did not work. Please try again."));
    } catch {
      setProblem({ field: null, message: NETWORK_ERROR });
    } finally {
      setSearching(false);
    }
  }

  async function remove() {
    if (sending.current || !window.confirm(`Remove ${row.name}? This cannot be undone.`)) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    try {
      const { ok, status, data } = await postJson({ action: "delete", id: row.id });
      if (ok || status === 404) {
        onDone();
        router.refresh();
      } else setProblem(problemFrom(data, "That could not be removed. Please try again."));
    } catch {
      setProblem({ field: null, message: NETWORK_ERROR });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} noValidate className="mt-4 grid gap-4 border-t border-ink/10 pt-4 sm:grid-cols-2">
      <DetailInputs prefix={prefix} level={row.level} problem={problem} values={{
        name: row.name, contactName: row.contactName ?? "", contactEmail: row.contactEmail ?? "", countries: row.countries.join(", "),
      }} />

      {above && (
        <fieldset className="sm:col-span-2">
          <legend className={labelClass}>Move under another {LEVEL_LABEL[above]} (optional)</legend>
          <div className="flex flex-wrap gap-2">
            <input aria-label={`Search for a ${LEVEL_LABEL[above]}`} type="search" value={query} autoComplete="off"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void find(); } }}
              className="input min-h-11 flex-1 text-sm" />
            <button type="button" onClick={find} disabled={searching} className="btn-secondary">
              {searching ? "Searching" : "Find"}
            </button>
          </div>
          <div className="mt-2 space-y-1 text-sm">
            <label className="flex min-h-11 items-center gap-2">
              <input type="radio" name={`${prefix}-move`} checked={moveTo === undefined} onChange={() => setMoveTo(undefined)} />
              Keep where it is
            </label>
            {row.level === "church" && row.parentId !== null && (
              <label className="flex min-h-11 items-center gap-2">
                <input type="radio" name={`${prefix}-move`} checked={moveTo === null} onChange={() => setMoveTo(null)} />
                No Conference above it
              </label>
            )}
            {hits?.map((hit) => (
              <label key={hit.id} className="flex min-h-11 items-center gap-2">
                <input type="radio" name={`${prefix}-move`} checked={moveTo === hit.id} onChange={() => setMoveTo(hit.id)} />
                {hit.name}
              </label>
            ))}
            {hits?.length === 0 && <p className="text-ink-soft">No {LEVEL_LABEL[above]} matches that name.</p>}
          </div>
        </fieldset>
      )}

      {problem && (
        <p id={`${prefix}-error`} role="alert" className="text-sm font-semibold text-clay-dark sm:col-span-2">{problem.message}</p>
      )}
      <div className="flex flex-wrap gap-3 sm:col-span-2">
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? <><Spinner className="h-4 w-4" /> Saving</> : "Save"}
        </button>
        <button type="button" onClick={onDone} className="btn-secondary">Close</button>
        {row.childCount === 0 && (
          <button type="button" onClick={remove} disabled={busy}
            className="inline-flex min-h-11 items-center text-sm font-semibold text-clay-dark underline">
            Remove
          </button>
        )}
      </div>
    </form>
  );
}

/** The add form, already set to the level and place Ray is looking at. */
function AddForm({ parent, levels }: { parent: Partner | null; levels: PartnerLevel[] }) {
  const router = useRouter();
  const [level, setLevel] = useState<PartnerLevel>(levels[0]);
  const [problem, setProblem] = useState<Problem>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const sending = useRef(false);

  async function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    setAdded(null);
    const details = detailsFrom(event.currentTarget);
    try {
      const { ok, data } = await postJson({ action: "create", level, parentId: parent?.id ?? null, ...details });
      if (ok) {
        setAdded(details.name.trim());
        setFormKey((k) => k + 1);
        router.refresh();
      } else setProblem(problemFrom(data, "That could not be saved. Please try again."));
    } catch {
      setProblem({ field: null, message: NETWORK_ERROR });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const title = levels.length === 1
    ? `Add a ${LEVEL_LABEL[levels[0]]}${parent ? ` under ${parent.name}` : ""}`
    : "Add to the network";

  return (
    <form key={formKey} onSubmit={add} noValidate aria-labelledby="partner-add"
      className="mt-6 grid gap-4 rounded-2xl border border-ink/10 bg-paper-deep p-5 sm:grid-cols-2">
      <h3 id="partner-add" className="font-display text-lg font-bold text-ink sm:col-span-2">{title}</h3>
      {levels.length > 1 && (
        <div className="sm:col-span-2">
          <label htmlFor="pa-level" className={labelClass}>What it is</label>
          <select id="pa-level" value={level} onChange={(e) => setLevel(e.target.value as PartnerLevel)} className="input min-h-11 text-sm">
            {levels.map((l) => (
              <option key={l} value={l}>{l === "church" && !parent ? "Church or school with no Conference above it" : LEVEL_LABEL[l]}</option>
            ))}
          </select>
        </div>
      )}
      <DetailInputs prefix="pa" level={level} problem={problem} values={{ name: "", contactName: "", contactEmail: "", countries: "" }} />
      {problem && <p id="pa-error" role="alert" className="text-sm font-semibold text-clay-dark sm:col-span-2">{problem.message}</p>}
      {added && <p role="status" className="text-sm font-semibold text-spruce sm:col-span-2">Added {added}.</p>}
      <button type="submit" disabled={busy} className="btn-primary sm:col-span-2">
        {busy ? <><Spinner className="h-4 w-4" /> Saving</> : "Add"}
      </button>
    </form>
  );
}

/**
 * One level of the church network on /admin/partners: the bodies under
 * `parent` (or the top, when parent is null), each with an Edit form, and a
 * form to add the next level down.
 */
export function PartnerManager({ parent, rows, olderHref = null, newestHref = null }: {
  parent: Partner | null;
  rows: Partner[] | null;
  /** Set when this page is full: the link to the next page. */
  olderHref?: string | null;
  /** Set on a later page: the link back to the first. */
  newestHref?: string | null;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const child = parent ? CHILD_LEVEL[parent.level] : null;
  const levels: PartnerLevel[] = parent ? (child ? [child] : []) : ["general_conference", "church"];
  const heading = parent ? (child ? `${LEVEL_PLURAL[child]} under ${parent.name}` : null) : "Top of the network";

  if (!heading) {
    return (
      <p className="mt-6 rounded-xl bg-ink/5 p-5 text-ink-soft">
        A church or school is the last level: nothing sits under it.
      </p>
    );
  }

  return (
    <section aria-labelledby="partner-list" className="mt-8">
      <h2 id="partner-list" className="font-display text-2xl font-bold text-ink">{heading}</h2>

      {rows === null ? (
        <p role="alert" className="mt-4 rounded-xl border border-clay/30 bg-clay/10 p-5 font-semibold text-clay-dark">
          The church network list cannot be read right now. Please reload the page in a minute.
        </p>
      ) : rows.length === 0 ? (
        <p className="mt-4 rounded-xl bg-ink/5 p-5 text-ink-soft">
          {newestHref ? "There are no more." : "Nothing here yet. Use the form below to add the first one."}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {rows.map((row) => (
            <li key={row.id} className="rounded-2xl border border-ink/10 bg-paper-deep p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <a href={`/admin/partners?in=${row.id}`} className="font-bold text-ink underline break-words">{row.name}</a>
                  {row.status === "pending" && (
                    <span className="ml-2 inline-block rounded-full bg-clay/15 px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-clay-dark">
                      Pending
                    </span>
                  )}
                  <p className="text-sm text-ink-soft">
                    {LEVEL_LABEL[row.level]}
                    {row.level !== "church" && `, ${row.childCount} under it`}
                    {row.level === "division" && (row.countries.length ? `, countries ${row.countries.join(", ")}` : ", no countries set yet")}
                  </p>
                  {(row.contactName || row.contactEmail) && (
                    <p className="text-sm text-ink-soft break-words">
                      Contact: {[row.contactName, row.contactEmail].filter(Boolean).join(", ")}
                    </p>
                  )}
                  {row.broughtInByName && <p className="text-sm text-ink-soft break-words">Brought in by {row.broughtInByName}</p>}
                  <JoinLink row={row} />
                  <FamilyLink row={row} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {row.status === "pending" && <ConfirmPending row={row} />}
                  {editing !== row.id && (
                    <button type="button" onClick={() => setEditing(row.id)} className="btn-secondary">Edit</button>
                  )}
                </div>
              </div>
              {editing === row.id && <EditRow row={row} onDone={() => setEditing(null)} />}
            </li>
          ))}
        </ul>
      )}

      {(newestHref || olderHref) && (
        <nav aria-label="More of this list" className="mt-4 flex flex-wrap gap-4 text-sm font-semibold">
          {newestHref && <a href={newestHref} className="inline-flex min-h-11 items-center underline">Back to the start</a>}
          {olderHref && <a href={olderHref} className="inline-flex min-h-11 items-center underline">Next page</a>}
        </nav>
      )}

      {/* Not while the list cannot be read: on a failed page Ray could not tell where a new body would go. */}
      {rows !== null && <AddForm key={parent?.id ?? "top"} parent={parent} levels={levels} />}
    </section>
  );
}
