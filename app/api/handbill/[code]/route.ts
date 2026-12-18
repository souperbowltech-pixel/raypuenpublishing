import { NextRequest, NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { HANDBILLS_PER_MINUTE, churchUrl, churchUrlForPrint, handbillInk, handbillLayout, type HandbillInk, type HandbillLayout } from "@/lib/church-link";
import { HANDBILL_TEMPLATES, buildHandbill } from "@/lib/handbill";
import { parseJoinCode } from "@/lib/partner-signup";
import { partnerByCode } from "@/lib/partner-store";
import { rateLimit, clientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const TEMPLATE_DIR = path.join(process.cwd(), "assets", "handbills");

/** Each template is read from disk once per server, not per download. */
const templates = new Map<string, Promise<Uint8Array>>();
function template(layout: HandbillLayout, ink: HandbillInk): Promise<Uint8Array> {
  const file = HANDBILL_TEMPLATES[layout][ink];
  let bytes = templates.get(file);
  if (!bytes) {
    bytes = readFile(path.join(TEMPLATE_DIR, file)).then((b) => new Uint8Array(b));
    // A failed read is not kept, so the next download tries again.
    bytes.catch(() => templates.delete(file));
    templates.set(file, bytes);
  }
  return bytes;
}

/** A person opens this link in a browser, so refusals are plain sentences, not JSON. */
function say(message: string, status: number, headers: Record<string, string> = {}) {
  return new NextResponse(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...headers } });
}

/**
 * A church's print-ready handbill: GET /api/handbill/<code>?layout=single|two-up&ink=color|bw.
 * Only a confirmed church has one, so a self-registered name cannot be printed
 * on a Puen Publishing flyer before the body above or Ray has vouched for it.
 */
export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const code = parseJoinCode(params.code);
  if (!code) return say("There is no handbill for this link.", 404);

  const limit = await rateLimit(`handbill:${clientIp(req)}`, HANDBILLS_PER_MINUTE, 60_000);
  if (!limit.ok) return say("Too many downloads just now. Please try again in a minute.", 429, { "Retry-After": String(limit.retryAfter) });

  const church = await partnerByCode(code);
  if (church === null) return say("The handbill cannot be made right now. Please try again in a few minutes.", 503);
  if (church === "missing" || church.level !== "church") return say("There is no handbill for this link.", 404);
  if (church.status !== "confirmed") {
    return say(`The handbill of ${church.name} is ready as soon as the church is confirmed. Please try this link again then.`, 403);
  }

  const { searchParams } = new URL(req.url);
  const layout = handbillLayout(searchParams.get("layout"));
  const ink = handbillInk(searchParams.get("ink"));

  let pdf: Uint8Array;
  try {
    pdf = await buildHandbill({
      template: await template(layout, ink), layout, ink, link: churchUrl(code), printUrl: churchUrlForPrint(code), churchName: church.name,
    });
  } catch (err) {
    console.error("[handbill] build failed", layout, ink, err instanceof Error ? err.message : "");
    return say("The handbill cannot be made right now. Please try again later.", 503);
  }
  const name = `Handbill-${code}-${layout === "two-up" ? "two-per-page" : "single"}-${ink === "bw" ? "black-and-white" : "colour"}.pdf`;
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"`,
      // The church's name can change; a day is short enough for that.
      "Cache-Control": "private, max-age=86400",
      "X-Robots-Tag": "noindex",
    },
  });
}
