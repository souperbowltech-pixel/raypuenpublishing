import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { HANDBILL_LAYOUTS, HANDBILL_INKS } from "@/lib/church-link";
import { HANDBILL_TEMPLATES, buildHandbill, drawable, fitText } from "@/lib/handbill";

/**
 * Built from the real templates in assets/handbills, so a moved or missing
 * template fails here, not in front of a church.
 */

/** Every content stream of the file, inflated where it is compressed, as one string. */
function pageText(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes);
  const parts: string[] = [];
  let at = 0;
  for (;;) {
    const start = raw.indexOf("stream", at);
    if (start < 0) break;
    const body = start + (raw[start + 6] === 0x0d ? 8 : 7);
    const end = raw.indexOf("endstream", body);
    if (end < 0) break;
    const chunk = raw.subarray(body, end);
    try { parts.push(inflateSync(chunk).toString("latin1")); } catch { parts.push(chunk.toString("latin1")); }
    at = end + 9;
  }
  return parts.join(" ").toUpperCase();
}

const template = (file: string) => new Uint8Array(readFileSync(path.join(process.cwd(), "assets", "handbills", file)));

describe("buildHandbill", () => {
  for (const layout of HANDBILL_LAYOUTS) {
    for (const ink of HANDBILL_INKS) {
      it(`makes a ${layout} ${ink} handbill on the template's own page`, async () => {
        const source = await PDFDocument.load(template(HANDBILL_TEMPLATES[layout][ink]));
        const bytes = await buildHandbill({
          template: template(HANDBILL_TEMPLATES[layout][ink]), layout, ink,
          link: "https://puenpublishing.com/c/ABCDEFGH", printUrl: "puenpublishing.com/c/ABCDEFGH", churchName: "Grace Church",
        });
        const out = await PDFDocument.load(bytes);
        expect(out.getPageCount()).toBe(1);
        expect(out.getPage(0).getSize()).toEqual(source.getPage(0).getSize());
        expect(out.getTitle()).toBe("Puen Publishing handbill: Grace Church");
        // The church's address and name are drawn on the page (as hex, inside compressed streams).
        const raw = pageText(bytes);
        expect(raw).toContain(Buffer.from("puenpublishing.com/c/ABCDEFGH").toString("hex").toUpperCase());
        expect(raw).toContain(Buffer.from("Shared by Grace Church").toString("hex").toUpperCase());
      });
    }
  }

  it("does not fail on a name the standard fonts cannot draw", async () => {
    const bytes = await buildHandbill({
      template: template(HANDBILL_TEMPLATES.single.color), layout: "single", ink: "color",
      link: "https://puenpublishing.com/c/ABCDEFGH", printUrl: "puenpublishing.com/c/ABCDEFGH", churchName: "الكنيسة",
    });
    expect((await PDFDocument.load(bytes)).getTitle()).toBe("Puen Publishing handbill: church");
  });
});

describe("text that fits the box", () => {
  it("keeps what the font can draw and drops the rest", async () => {
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
    expect(drawable("Iglesia Adventista Águila ☃ de  Paz", font)).toBe("Iglesia Adventista Águila de Paz");
  });

  it("cuts a long name with an ellipsis so it never runs past the box", async () => {
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
    const line = fitText(`Shared by ${"Very Long Church Name ".repeat(10)}`, font, 11, 200);
    expect(line.endsWith("...")).toBe(true);
    expect(font.widthOfTextAtSize(line, 11)).toBeLessThanOrEqual(200);
    expect(fitText("Shared by Grace Church", font, 11, 200)).toBe("Shared by Grace Church");
  });
});
