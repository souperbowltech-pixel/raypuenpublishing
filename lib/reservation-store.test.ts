import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReservationInput } from "@/lib/reservations";

/**
 * The query builder is faked so these tests check what this module does with
 * the database's answers: the row it sends, how duplicates are folded, the
 * paging it asks for, and that every failure becomes a result the caller can use.
 */
const calls: { method: string; args: unknown[] }[] = [];
let answers: { data: unknown; error: unknown }[] = [];
let answer: { data: unknown; error: unknown } = { data: null, error: null };

function builder() {
  const chain: Record<string, unknown> = {};
  for (const method of ["from", "upsert", "select", "order", "limit", "or", "range", "single"]) {
    chain[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return chain;
    };
  }
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve(answers.shift() ?? answer).then(resolve);
  return chain;
}

let dbConfigured = true;
vi.mock("@/lib/supabase", () => ({
  get supabase() {
    return dbConfigured ? builder() : null;
  },
}));

const sendEmailMock = vi.fn();
let emailOn = true;
vi.mock("@/lib/email", () => ({
  sendEmail: (...args: unknown[]) => sendEmailMock(...args),
  emailConfigured: () => emailOn,
  redactEmail: () => "m***@family.example",
}));
vi.mock("@/lib/notifications", () => ({ approvalRecipient: () => "ray@inbox.example" }));

const store = await import("@/lib/reservation-store");

const input: ReservationInput = { name: "Maria Santos", email: "maria@family.example", book: "geezy-book-1", copies: 2 };

const dbRow = (i: number) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  name: `Parent ${i}`,
  email: `p${i}@family.example`,
  book: "neighborhood-book-1",
  copies: 1,
  created_at: "2026-12-02T10:00:00.123456+00:00",
  updated_at: "2026-12-02T10:00:00.123456+00:00",
});

beforeEach(() => {
  calls.length = 0;
  answers = [];
  answer = { data: null, error: null };
  dbConfigured = true;
  emailOn = true;
  sendEmailMock.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("saveReservation", () => {
  it("inserts a new reservation and says it was created", async () => {
    answer = { data: [{ id: "row-1" }], error: null };
    expect(await store.saveReservation(input)).toEqual({ ok: true, created: true });
    const upsert = calls.find((c) => c.method === "upsert")!;
    expect(upsert.args[0]).toEqual({ name: "Maria Santos", email: "maria@family.example", book: "geezy-book-1", copies: 2 });
    // The first reservation wins: a repeat with the same email cannot rewrite the name or copies.
    expect(upsert.args[1]).toEqual({ onConflict: "email,book", ignoreDuplicates: true });
  });

  it("says nothing was created when this email already reserved this book", async () => {
    answer = { data: [], error: null };
    expect(await store.saveReservation(input)).toEqual({ ok: true, created: false });
  });

  it("reports an error, never success, when the database refuses", async () => {
    answer = { data: null, error: { code: "23514", message: "check violation" } };
    expect(await store.saveReservation(input)).toEqual({ ok: false, reason: "error" });
  });

  it("reports unavailable when no database is configured", async () => {
    dbConfigured = false;
    expect(await store.saveReservation(input)).toEqual({ ok: false, reason: "unavailable" });
  });
});

describe("listReservations", () => {
  it("reads newest first, one page, with the id breaking ties", async () => {
    answer = { data: [dbRow(1)], error: null };
    const rows = await store.listReservations();
    expect(rows).toEqual([
      expect.objectContaining({ name: "Parent 1", book: "neighborhood-book-1", createdAt: "2026-12-02T10:00:00.123456+00:00" }),
    ]);
    expect(calls.filter((c) => c.method === "order").map((c) => c.args)).toEqual([
      ["created_at", { ascending: false }],
      ["id", { ascending: false }],
    ]);
    expect(calls.find((c) => c.method === "limit")!.args).toEqual([store.RESERVATIONS_PAGE_SIZE]);
    expect(calls.some((c) => c.method === "or")).toBe(false);
  });

  it("continues after a valid cursor and ignores a malformed one", async () => {
    answer = { data: [], error: null };
    await store.listReservations(`2026-12-02T10:00:00.123456+00:00|${dbRow(1).id}`);
    expect(calls.find((c) => c.method === "or")!.args[0]).toContain(`id.lt.${dbRow(1).id}`);
    calls.length = 0;
    await store.listReservations("2026-12-02),id.gt.(0|x");
    expect(calls.some((c) => c.method === "or")).toBe(false);
  });

  it("returns null, not an empty list, when the table cannot be read", async () => {
    answer = { data: null, error: { code: "42P01", message: "missing" } };
    expect(await store.listReservations()).toBeNull();
    dbConfigured = false;
    expect(await store.listReservations()).toBeNull();
  });
});

describe("listAllReservations", () => {
  it("reads in batches of 1,000 until a short batch", async () => {
    answers = [
      { data: Array.from({ length: 1000 }, (_, i) => dbRow(i)), error: null },
      { data: [dbRow(1000)], error: null },
    ];
    const rows = await store.listAllReservations();
    expect(rows).toHaveLength(1001);
    expect(calls.filter((c) => c.method === "range").map((c) => c.args)).toEqual([[0, 999], [1000, 1999]]);
  });

  it("refuses, rather than cutting off, a list longer than the CSV ceiling", async () => {
    const full = { data: Array.from({ length: 1000 }, (_, i) => dbRow(i)), error: null };
    answers = Array.from({ length: store.CSV_MAX_ROWS / 1000 }, () => full);
    expect(await store.listAllReservations()).toBeNull();
  });

  it("returns null when any batch fails, so a partial CSV is never offered as complete", async () => {
    answers = [
      { data: Array.from({ length: 1000 }, (_, i) => dbRow(i)), error: null },
      { data: null, error: { code: "57014", message: "timeout" } },
    ];
    expect(await store.listAllReservations()).toBeNull();
  });
});

describe("reservationsCsv", () => {
  it("defuses a formula hidden behind spaces, keeps quotes and commas, and opens in Excel", () => {
    const csv = store.reservationsCsv([
      { id: "x", name: " 	+SUM(A1)", email: "a@b.example", book: "neighborhood-book-1", copies: 1, createdAt: "t1", updatedAt: "t2" },
      { id: "y", name: 'Li "Lily", Wei 李', email: "c@d.example", book: "geezy-book-1", copies: 1, createdAt: "t1", updatedAt: "t2" },
    ]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("\"' 	+SUM(A1)\"");
    expect(csv).toContain('"Li ""Lily"", Wei 李"');
  });

  it("names the book and defuses a formula in a name", () => {
    const csv = store.reservationsCsv([
      { id: "x", name: "=HYPERLINK(\"http://evil\")", email: "a@b.example", book: "geezy-book-1", copies: 3, createdAt: "t1", updatedAt: "t2" },
    ]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain("\"'=HYPERLINK(\"\"http://evil\"\")\"");
    expect(csv).toContain("The Adventures of Geezy Goober");
    expect(csv).toContain('"3"');
  });
});

describe("notifyReservation", () => {
  it("emails Ray the reservation with the parent as reply-to", async () => {
    sendEmailMock.mockResolvedValue({ sent: true, id: "e1" });
    expect(await store.notifyReservation(input)).toEqual({ sent: true, id: "e1" });
    const msg = sendEmailMock.mock.calls[0][0];
    expect(msg).toMatchObject({ to: "ray@inbox.example", replyTo: "maria@family.example", subject: "Book reserved: 2 copies" });
    expect(msg.text).toContain("not a paid order");
    expect(msg.text).toContain("Maria Santos");
  });

  it("sends nothing when email is not configured", async () => {
    emailOn = false;
    expect(await store.notifyReservation(input)).toEqual({ sent: false, reason: "not-configured" });
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it("passes a failed send back to the caller", async () => {
    sendEmailMock.mockResolvedValue({ sent: false, reason: "timeout" });
    expect(await store.notifyReservation({ ...input, copies: 1 })).toEqual({ sent: false, reason: "timeout" });
    expect(sendEmailMock.mock.calls[0][0].subject).toBe("Book reserved: 1 copy");
  });
});
