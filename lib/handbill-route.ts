import { NextResponse, type NextRequest } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { HANDBILLS_PER_MINUTE, handbillInk, handbillLayout, type HandbillInk, type HandbillLayout } from "@/lib/church-link";
import { HANDBILL_TEMPLATES, buildHandbill } from "@/lib/handbill";
import { rateLimit, clientIp } from "@/lib/rate-limit";

/**
 * What the church and sharer handbill routes share: the download limit, the
 * templates (read once per server), the build and the PDF answer. Each route
 * decides on its own who has a handbill.
 */

const TEMPLATE_DIR = path.join(process.cwd(), "assets", "handbills");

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

/** A person opens these links in a browser, so refusals are plain sentences, not JSON. */
export function say(message: string, status: number, headers: Record<string, string> = {}) {
  return new NextResponse(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...headers } });
}

/** The per-connection download limit; null when the download may go ahead. */
export async function handbillLimit(req: NextRequest): Promise<NextResponse | null> {
  const limit = await rateLimit(`handbill:${clientIp(req)}`, HANDBILLS_PER_MINUTE, 60_000);
  return limit.ok ? null : say("Too many downloads just now. Please try again in a minute.", 429, { "Retry-After": String(limit.retryAfter) });
}

/** Builds the handbill the query asks for and answers it as a download. */
export async function handbillResponse(req: NextRequest, input: {
  code: string; link: string; printUrl: string; sharedBy: string;
}): Promise<NextResponse> {
  const { searchParams } = new URL(req.url);
  const layout = handbillLayout(searchParams.get("layout"));
  const ink = handbillInk(searchParams.get("ink"));

  let pdf: Uint8Array;
  try {
    pdf = await buildHandbill({
      template: await template(layout, ink), layout, ink, link: input.link, printUrl: input.printUrl, sharedBy: input.sharedBy,
    });
  } catch (err) {
    console.error("[handbill] build failed", layout, ink, err instanceof Error ? err.message : "");
    return say("The handbill cannot be made right now. Please try again later.", 503);
  }
  const name = `Handbill-${input.code}-${layout === "two-up" ? "two-per-page" : "single"}-${ink === "bw" ? "black-and-white" : "colour"}.pdf`;
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"`,
      // The name on it can change; a day is short enough for that.
      "Cache-Control": "private, max-age=86400",
      "X-Robots-Tag": "noindex",
    },
  });
}
