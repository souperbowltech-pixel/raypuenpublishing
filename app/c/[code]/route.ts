import type { NextRequest } from "next/server";
import { CHURCH_COOKIE } from "@/lib/church-cookie";
import { partnerByCode } from "@/lib/partner-store";
import { followReferral } from "@/lib/referral-cookie";

export const dynamic = "force-dynamic";

/**
 * /c/<code>: a church's own link for its families, printed as the handbill's
 * QR. It remembers the church and sends the family on to the free kit.
 */
export function GET(req: NextRequest, { params }: { params: { code: string } }) {
  return followReferral(req, {
    rawCode: params.code,
    cookie: CHURCH_COOKIE,
    target: "/welcome?ref=church",
    kind: "church",
    isReferrer: async (code) => {
      const found = await partnerByCode(code);
      if (found === null) return null;
      return found !== "missing" && found.level === "church";
    },
  });
}
