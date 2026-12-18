import type { NextRequest } from "next/server";
import { handbillLimit, handbillResponse, say } from "@/lib/handbill-route";
import { parseJoinCode } from "@/lib/partner-signup";
import { sharerByCode } from "@/lib/sharer-store";
import { sharerUrl, sharerUrlForPrint } from "@/lib/sharers";

export const dynamic = "force-dynamic";

/**
 * A sharer's print-ready handbill: GET /api/handbill/s/<code>?layout=single|two-up&ink=color|bw.
 * The code reaches a sharer only through their own inbox, so the name printed
 * on it belongs to someone who owns that address.
 */
export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const code = parseJoinCode(params.code);
  if (!code) return say("There is no handbill for this link.", 404);

  const limited = await handbillLimit(req);
  if (limited) return limited;

  const sharer = await sharerByCode(code);
  if (sharer === null) return say("The handbill cannot be made right now. Please try again in a few minutes.", 503);
  if (sharer === "missing") return say("There is no handbill for this link.", 404);

  return handbillResponse(req, { code, link: sharerUrl(code), printUrl: sharerUrlForPrint(code), sharedBy: sharer.name });
}
