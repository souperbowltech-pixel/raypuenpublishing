import { NextRequest, NextResponse } from "next/server";
import { campaignAdminGate } from "@/lib/campaign-admin";
import { campaignJson, CAMPAIGN_HEADERS } from "@/lib/campaign-http";
import { creditStatement } from "@/lib/statement-store";
import { laMonthOf, parseMonth, statementCsv } from "@/lib/statements";

export const dynamic = "force-dynamic";

/** One month's statement as a CSV, for Ray: GET /api/admin/statements?month=YYYY-MM. Signed-in admins only. */
export async function GET(req: NextRequest) {
  const gate = await campaignAdminGate(req);
  if (gate) return gate;
  const { month, from, to } = parseMonth(new URL(req.url).searchParams.get("month"));
  const rows = await creditStatement(from, to);
  if (!rows) return campaignJson({ error: "The statement could not be loaded." }, 503);
  return new NextResponse(statementCsv(rows, month, month === laMonthOf(new Date())), {
    headers: {
      ...CAMPAIGN_HEADERS,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="puen-statement-${month}.csv"`,
    },
  });
}
