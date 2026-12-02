import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ReservationsList } from "@/components/admin/ReservationsList";
import { RESERVATIONS_PAGE_SIZE, type ReservationRow } from "@/lib/reservation-store";

const row = (i: number, over: Partial<ReservationRow> = {}): ReservationRow => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  name: `Parent ${i}`,
  email: `p${i}@family.example`,
  book: "neighborhood-book-1",
  copies: 1,
  createdAt: "2026-12-02T10:00:00.123456+00:00",
  updatedAt: "2026-12-02T10:00:00.123456+00:00",
  ...over,
});

describe("ReservationsList", () => {
  it("says plainly when the list could not be read, instead of looking empty", () => {
    const html = renderToStaticMarkup(<ReservationsList rows={null} paged={false} />);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Nothing has been lost");
  });

  it("tells Ray where reservations will appear when there are none, and on an empty older page", () => {
    expect(renderToStaticMarkup(<ReservationsList rows={[]} paged={false} />)).toContain("No reservations yet");
    const older = renderToStaticMarkup(<ReservationsList rows={[]} paged />);
    expect(older).toContain("There are no older reservations");
    expect(older).toContain('href="/admin#reservations"');
  });

  it("shows each reservation with its book, copies and the CSV download", () => {
    const html = renderToStaticMarkup(<ReservationsList rows={[row(1, { copies: 3, book: "geezy-book-1" })]} paged={false} />);
    expect(html).toContain("Parent 1");
    expect(html).toContain("3 copies of The Adventures of Geezy Goober");
    expect(html).toContain('href="/api/admin/reservations"');
    expect(html).not.toContain("Older reservations");
  });

  it("escapes a name and keeps an email with ?cc= inside one mailto address", () => {
    const html = renderToStaticMarkup(
      <ReservationsList rows={[row(1, { name: "<script>x</script>", email: "a?cc=evil@x.example" })]} paged={false} />
    );
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('href="mailto:a%3Fcc%3Devil@x.example"');
  });

  it("offers older reservations only when a full page came back", () => {
    const full = Array.from({ length: RESERVATIONS_PAGE_SIZE }, (_, i) => row(i));
    const html = renderToStaticMarkup(<ReservationsList rows={full} paged={false} />);
    const last = full[full.length - 1];
    expect(html).toContain(`/admin?rbefore=${encodeURIComponent(`${last.createdAt}|${last.id}`)}#reservations`);
    expect(renderToStaticMarkup(<ReservationsList rows={full.slice(1)} paged={false} />)).not.toContain("Older reservations");
  });
});
