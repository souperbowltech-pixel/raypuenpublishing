import { NextRequest, NextResponse } from "next/server";
import { campaignAdminGate } from "@/lib/campaign-admin";
import { campaignJson, CAMPAIGN_HEADERS } from "@/lib/campaign-http";
import { listAllReservations, reservationsCsv } from "@/lib/reservation-store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Every book reservation as one CSV, for Ray. Signed-in admins only. */
export async function GET(req: NextRequest) {
  const gate = await campaignAdminGate(req);
  if (gate) return gate;
  const rows = await listAllReservations();
  if (!rows) return campaignJson({ error: "Reservations could not be loaded." }, 503);
  return new NextResponse(reservationsCsv(rows), {
    headers: {
      ...CAMPAIGN_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="book-reservations.csv"',
    },
  });
}
