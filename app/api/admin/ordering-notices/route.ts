import { NextRequest } from "next/server";
import { campaignAdminGate } from "@/lib/campaign-admin";
import { campaignJson, readCampaignJson } from "@/lib/campaign-http";
import { isStripeTestMode } from "@/lib/stripe";
import { orderingNoticeProblems, orderingNoticeSummary, prepareOrderingNotices } from "@/lib/ordering-notice-store";
import { deliverOrderingNotices, TEST_MODE_REFUSAL } from "@/lib/ordering-notice";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The "ordering is open" emails, run by hand from /admin. "prepare" fills the
 * outbox from both reservation lists; "send" sends one batch of up to 5. The
 * page keeps calling "send" until nothing is sent. Both refuse while payments
 * are in test mode: the email would say ordering is open when it is not.
 */
export async function POST(req: NextRequest) {
  const gate = await campaignAdminGate(req);
  if (gate) return gate;
  const parsed = await readCampaignJson(req);
  if (!parsed.ok) return parsed.response;
  const action = parsed.body.action;
  if (action !== "prepare" && action !== "send") return campaignJson({ error: "Unknown action." }, 400);
  if (isStripeTestMode()) return campaignJson({ error: TEST_MODE_REFUSAL }, 409);

  if (action === "prepare") {
    const waiting = await prepareOrderingNotices();
    if (waiting === null) return campaignJson({ error: "The list could not be prepared. Nothing was sent." }, 503);
    return campaignJson({ waiting, ...(await progress()) });
  }

  const result = await deliverOrderingNotices();
  if (!result.ok) {
    return campaignJson(
      { error: result.reason === "test-mode" ? TEST_MODE_REFUSAL : "The emails could not be read just now. Nothing more was sent." },
      result.reason === "test-mode" ? 409 : 503
    );
  }
  return campaignJson({ accepted: result.accepted, pending: result.pending, ...(await progress()) });
}

async function progress() {
  const [summary, problems] = await Promise.all([orderingNoticeSummary(), orderingNoticeProblems()]);
  return { summary, problems };
}
