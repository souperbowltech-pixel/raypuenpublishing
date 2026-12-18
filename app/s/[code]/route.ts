import type { NextRequest } from "next/server";
import { SHARER_COOKIE } from "@/lib/church-cookie";
import { followReferral } from "@/lib/referral-cookie";
import { sharerByCode } from "@/lib/sharer-store";

export const dynamic = "force-dynamic";

/**
 * /s/<code>: a sharer's own link, printed as their handbill's QR. It remembers
 * the sharer and sends the family on to the free kit.
 */
export function GET(req: NextRequest, { params }: { params: { code: string } }) {
  return followReferral(req, {
    rawCode: params.code,
    cookie: SHARER_COOKIE,
    target: "/welcome?ref=direct",
    kind: "sharer",
    isReferrer: async (code) => {
      const found = await sharerByCode(code);
      return found === null ? null : found !== "missing";
    },
  });
}
