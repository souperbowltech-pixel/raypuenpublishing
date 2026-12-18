import { NextRequest } from "next/server";
import { validateVote } from "@/lib/campaign";
import { campaignReady, saveVote, setVoteChurch, setVoteSharer } from "@/lib/campaign-store";
import { CHURCH_COOKIE, SHARER_COOKIE } from "@/lib/church-cookie";
import { readReferralCookie } from "@/lib/referral-cookie";
import { partnerByCode } from "@/lib/partner-store";
import { sharerByCode } from "@/lib/sharer-store";
import { campaignJson, readCampaignJson, campaignLimit } from "@/lib/campaign-http";
import { deliverCampaignMessages } from "@/lib/campaign-delivery";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function POST(req: NextRequest) {
  const parsed = await readCampaignJson(req);
  if (!parsed.ok) return parsed.response;
  if (parsed.body.website) return campaignJson({ error: "Please check the form." }, 400);
  const input = validateVote(parsed.body);
  if (!input.ok) return campaignJson({ error: input.error, field: input.field }, 400);
  const limited = await campaignLimit(req, "vote", input.value.submissionId);
  if (limited) return limited;
  if (!await campaignReady()) return campaignJson({ error: "The Starter Kit is temporarily unavailable. Please try again soon." }, 503);
  const saved = await saveVote(input.value);
  if (saved.status === "unavailable") return campaignJson({ error: "We could not save your request. Please try again." }, 503);
  if (saved.status === "conflict") return campaignJson({ error: "This request changed. Reload the page to start a new request." }, 409);
  if (saved.status !== "saved" && saved.status !== "replay") return campaignJson({ message: "If you requested this kit before, please use the private link in that email. Contact Puen Publishing if you need help." });
  await creditReferral(req, saved.id);
  await deliverCampaignMessages(saved.id);
  return campaignJson({ receipt: saved.receipt });
}

/** How long the church credit may hold up a family's answer. */
const CREDIT_TIMEOUT_MS = 3_000;

/**
 * Credits the request to the church (/c/<code>) and the sharer (/s/<code>)
 * whose links the family came through, each looked up again, never trusted
 * from the cookie alone. A sharer's church counts when the family brought no
 * church of its own. Best effort: the request is already saved, so nothing
 * here may fail or stall it.
 */
async function creditReferral(req: NextRequest, voteId: string) {
  const churchCode = readReferralCookie(req.cookies.get(CHURCH_COOKIE)?.value);
  const sharerCode = readReferralCookie(req.cookies.get(SHARER_COOKIE)?.value);
  if (!churchCode && !sharerCode) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      (async () => {
        const [church, sharer] = await Promise.all([
          churchCode ? partnerByCode(churchCode) : null,
          sharerCode ? sharerByCode(sharerCode) : null,
        ]);
        const found = sharer && sharer !== "missing" ? sharer : null;
        // The family's own church link decides its church. Only a family that came
        // through no church link at all takes its sharer's church; a church link
        // that cannot be read right now must not be replaced by another church.
        const ownChurch = church && church !== "missing" && church.level === "church" ? church.id : null;
        // A church link that names no church counts as none; one that cannot be read now counts as unknown.
        const churchId = ownChurch ?? (churchCode && church === null ? null : found?.churchId ?? null);
        await Promise.all([
          found ? setVoteSharer(voteId, found.id) : null,
          churchId ? setVoteChurch(voteId, churchId) : null,
        ]);
      })(),
      new Promise<void>((resolve) => { timer = setTimeout(() => { console.warn("[campaign] referral credit timed out"); resolve(); }, CREDIT_TIMEOUT_MS); }),
    ]);
  } catch {
    console.error("[campaign] referral credit failed");
  } finally {
    clearTimeout(timer);
  }
}
