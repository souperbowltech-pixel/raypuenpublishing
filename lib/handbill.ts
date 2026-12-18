import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import QRCode from "qrcode";
import type { HandbillInk, HandbillLayout } from "@/lib/church-link";

/**
 * A church's own handbill: Ray's approved handbill (assets/handbills) with its
 * QR code and address replaced by the church's family link, and a small
 * "Shared by" line. Everything else on the page stays exactly as Ray approved.
 *
 * Positions are measured from the template PDFs, in PDF points from the top
 * left (the template's own frame); they are turned into pdf-lib's bottom-left
 * frame when drawn.
 */

export const HANDBILL_TEMPLATES: Record<HandbillLayout, Record<HandbillInk, string>> = {
  single: { color: "NC_Handbill_COLOR.pdf", bw: "NC_Handbill_BLACK_AND_WHITE.pdf" },
  "two-up": { color: "NC_Handbill_TWO_UP_COLOR.pdf", bw: "NC_Handbill_TWO_UP_BLACK_AND_WHITE.pdf" },
};

type Slot = {
  /** The old QR code. */
  qr: { x: number; y: number; size: number };
  /** The old address line: baseline, size, and the area to clear. */
  url: { x: number; baseline: number; size: number; clearTop: number; clearBottom: number; clearRight: number };
  /** Where the "Shared by" line goes, under "to receive your instant download!". */
  sharedBy: { baseline: number; size: number; maxWidth: number };
};

const SINGLE: Slot = {
  qr: { x: 422, y: 590, size: 140 },
  url: { x: 56, baseline: 661, size: 17, clearTop: 642, clearBottom: 667, clearRight: 412 },
  sharedBy: { baseline: 705, size: 11, maxWidth: 350 },
};

const twoUp = (dx: number): Slot => ({
  qr: { x: 266 + dx, y: 468, size: 108 },
  url: { x: 26 + dx, baseline: 513.5, size: 10.5, clearTop: 501.5, clearBottom: 517.5, clearRight: 260 + dx },
  sharedBy: { baseline: 543.5, size: 8, maxWidth: 232 },
});

export const HANDBILL_SLOTS: Record<HandbillLayout, Slot[]> = {
  single: [SINGLE],
  "two-up": [twoUp(0), twoUp(396)],
};

/** The address colour on each template. */
const URL_COLOR: Record<HandbillInk, ReturnType<typeof rgb>> = {
  color: rgb(0xb4 / 255, 0x53 / 255, 0x2a / 255),
  bw: rgb(0, 0, 0),
};
const SOFT_COLOR: Record<HandbillInk, ReturnType<typeof rgb>> = {
  color: rgb(0x1f / 255, 0x2a / 255, 0x37 / 255),
  bw: rgb(0, 0, 0),
};

/**
 * Text the standard PDF fonts can draw (WinAnsi). Anything else, such as
 * letters outside Latin, is left out rather than failing the whole handbill.
 */
export function drawable(text: string, font: PDFFont): string {
  let out = "";
  for (const ch of text.normalize("NFC")) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      // Not in the font's character set: dropped.
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

/** Cut with an ellipsis until it fits the width. */
export function fitText(text: string, font: PDFFont, size: number, maxWidth: number): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && font.widthOfTextAtSize(`${cut}...`, size) > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}...`;
}

function drawSlot(page: PDFPage, slot: Slot, qr: Awaited<ReturnType<PDFDocument["embedPng"]>>, input: {
  printUrl: string; sharedBy: string; ink: HandbillInk; bold: PDFFont; regular: PDFFont;
}) {
  const height = page.getHeight();
  const white = rgb(1, 1, 1);
  const { qr: q, url, sharedBy } = slot;

  page.drawRectangle({ x: q.x - 1, y: height - q.y - q.size - 1, width: q.size + 2, height: q.size + 2, color: white });
  page.drawImage(qr, { x: q.x, y: height - q.y - q.size, width: q.size, height: q.size });

  page.drawRectangle({
    x: url.x - 1, y: height - url.clearBottom, width: url.clearRight - url.x + 1, height: url.clearBottom - url.clearTop, color: white,
  });
  // Shrunk to fit a longer address, but never below what still reads on paper.
  const urlSize = Math.max(url.size * 0.7, Math.min(url.size, url.size * (url.clearRight - url.x - 4) / input.bold.widthOfTextAtSize(input.printUrl, url.size)));
  page.drawText(input.printUrl, { x: url.x, y: height - url.baseline, size: urlSize, font: input.bold, color: URL_COLOR[input.ink] });

  const name = drawable(input.sharedBy, input.regular);
  if (name) {
    const line = fitText(`Shared by ${name}`, input.regular, sharedBy.size, sharedBy.maxWidth);
    page.drawText(line, { x: url.x, y: height - sharedBy.baseline, size: sharedBy.size, font: input.regular, color: SOFT_COLOR[input.ink] });
  }
}

/**
 * The finished handbill as PDF bytes. `template` is the matching file from
 * HANDBILL_TEMPLATES; `sharedBy` is the church's or the sharer's name.
 */
export async function buildHandbill(input: {
  template: Uint8Array; layout: HandbillLayout; ink: HandbillInk; link: string; printUrl: string; sharedBy: string;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(input.template);
  const page = pdf.getPage(0);
  const [bold, regular] = await Promise.all([pdf.embedFont(StandardFonts.HelveticaBold), pdf.embedFont(StandardFonts.Helvetica)]);
  // Error correction M, as on the approved handbill: still reads when a copy is a little smudged.
  const png = await QRCode.toBuffer(input.link, { errorCorrectionLevel: "M", margin: 1, width: 600, color: { dark: "#000000", light: "#ffffff" } });
  const qr = await pdf.embedPng(png);
  for (const slot of HANDBILL_SLOTS[input.layout]) {
    drawSlot(page, slot, qr, { printUrl: input.printUrl, sharedBy: input.sharedBy, ink: input.ink, bold, regular });
  }
  const named = drawable(input.sharedBy, regular);
  pdf.setTitle(named ? `Puen Publishing handbill: ${named}` : "Puen Publishing handbill");
  return pdf.save();
}
