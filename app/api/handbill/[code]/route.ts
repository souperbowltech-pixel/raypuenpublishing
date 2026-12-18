import type { NextRequest } from "next/server";
import { churchUrl, churchUrlForPrint } from "@/lib/church-link";
import { handbillLimit, handbillResponse, say } from "@/lib/handbill-route";
import { parseJoinCode } from "@/lib/partner-signup";
import { partnerByCode } from "@/lib/partner-store";

export const dynamic = "force-dynamic";

/**
 * A church's print-ready handbill: GET /api/handbill/<code>?layout=single|two-up&ink=color|bw.
 * Only a confirmed church has one, so a self-registered name cannot be printed
 * on a Puen Publishing flyer before the body above or Ray has vouched for it.
 */
export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const code = parseJoinCode(params.code);
  if (!code) return say("There is no handbill for this link.", 404);

  const limited = await handbillLimit(req);
  if (limited) return limited;

  const church = await partnerByCode(code);
  if (church === null) return say("The handbill cannot be made right now. Please try again in a few minutes.", 503);
  if (church === "missing" || church.level !== "church") return say("There is no handbill for this link.", 404);
  if (church.status !== "confirmed") {
    return say(`The handbill of ${church.name} is ready as soon as the church is confirmed. Please try this link again then.`, 403);
  }

  return handbillResponse(req, { code, link: churchUrl(code), printUrl: churchUrlForPrint(code), sharedBy: church.name });
}
