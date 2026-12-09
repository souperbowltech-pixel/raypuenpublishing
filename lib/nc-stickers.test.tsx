import { afterEach, describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import sheet from "@/lib/nc-stickers.json";
import { NC_STICKER_BADGES, NC_STICKER_SHEET_PATH, NC_STICKER_SHEET_SIZE, ncStickerImagePath } from "@/lib/nc-stickers";
import { SAMPLE_ENTRIES } from "@/lib/neighborhood";
import { NcPortalPage } from "@/components/neighborhood/NcPortalPage";
import NeighborhoodPage from "@/app/neighborhood/page";
import { NC_PORTALS } from "@/lib/nc-portals";
import { PRINTED_BOOKS } from "@/lib/checkout";

const script = path.resolve("scripts/build-nc-sticker-sheet.mjs");
const committed = path.resolve("public", NC_STICKER_SHEET_PATH.slice(1));
const badgeDir = path.resolve("public/neighborhood/stickers");
const folders: string[] = [];
const tmp = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nc-stickers-")); folders.push(dir); return dir; };
afterEach(() => { for (const dir of folders.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
const build = (args: string[]) => execFileSync(process.execPath, [script, ...args], { stdio: "pipe", timeout: 30_000 });

function pageContent(pdf: PDFDocument) {
  const contents = pdf.getPage(0).node.Contents();
  const streams = contents instanceof PDFArray
    ? Array.from({ length: contents.size() }, (_, i) => contents.lookup(i, PDFRawStream))
    : contents instanceof PDFRawStream ? [contents] : [];
  return streams.map((s) => Buffer.from(decodePDFRawStream(s).decode()).toString("latin1")).join("\n");
}
const hex = (text: string) => Buffer.from(text, "latin1").toString("hex").toUpperCase();
function sheetWith(change: (data: typeof sheet) => unknown) {
  const file = path.join(tmp(), "sheet.json");
  fs.writeFileSync(file, JSON.stringify(change(JSON.parse(JSON.stringify(sheet)))));
  return file;
}

describe("NC Book 1 sticker sheet", () => {
  it("names 25 distinct badges, each with its image", () => {
    expect(NC_STICKER_BADGES).toHaveLength(25);
    expect(new Set(NC_STICKER_BADGES).size).toBe(25);
    for (let entry = 1; entry <= 25; entry++) {
      expect(fs.existsSync(path.resolve("public", ncStickerImagePath(entry).slice(1)))).toBe(true);
    }
  });

  it("keeps each badge on its entry number, as the sample kit names them", () => {
    for (const entry of SAMPLE_ENTRIES) expect(`${NC_STICKER_BADGES[entry.entry - 1]} Badge`).toBe(entry.badge);
  });

  it("committed PDF is exactly what the sources build", () => {
    const out = path.join(tmp(), "sheet.pdf");
    build(["--out", out]);
    expect(fs.readFileSync(out).equals(fs.readFileSync(committed))).toBe(true);
  });

  it("is one Letter page with all 25 badges, dashed cut guides, the instructions and every caption", async () => {
    const pdf = await PDFDocument.load(fs.readFileSync(committed));
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    expect(pdf.getTitle()).toBe(sheet.title);
    const xobjects = pdf.getPage(0).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
    const images = xobjects.keys().filter((key) => {
      const obj = xobjects.lookup(key);
      return obj instanceof PDFRawStream && obj.dict.get(PDFName.of("Subtype")) === PDFName.of("Image");
    });
    expect(images).toHaveLength(25);
    const content = pageContent(pdf);
    expect(content.match(/\[3 3\] 0 d/g)).toHaveLength(25);
    for (const line of [sheet.title, ...sheet.instructions]) expect(content).toContain(hex(line));
    NC_STICKER_BADGES.forEach((name, i) => expect(content).toContain(hex(`${i + 1}. ${name}`)));
  });

  it("states the real file size next to the download", () => {
    const mb = fs.statSync(committed).size / 1_000_000;
    expect(NC_STICKER_SHEET_SIZE).toBe(`${mb.toFixed(1)} MB`);
    expect(mb).toBeLessThan(3);
  });

  it("refuses to build when a badge image is missing, and writes nothing", () => {
    const dir = tmp();
    for (let entry = 1; entry <= 24; entry++) {
      const name = `${String(entry).padStart(2, "0")}.jpg`;
      fs.copyFileSync(path.join(badgeDir, name), path.join(dir, name));
    }
    expect(() => build(["--out", path.join(dir, "sheet.pdf"), "--badge-dir", dir])).toThrow(/Badge 25 is missing/);
    expect(fs.existsSync(path.join(dir, "sheet.pdf"))).toBe(false);
  });

  it("refuses a badge file that is not a JPEG, and writes nothing", () => {
    const dir = tmp();
    for (let entry = 1; entry <= 25; entry++) {
      const name = `${String(entry).padStart(2, "0")}.jpg`;
      fs.copyFileSync(path.join(badgeDir, name), path.join(dir, name));
    }
    fs.writeFileSync(path.join(dir, "07.jpg"), "not an image");
    expect(() => build(["--out", path.join(dir, "sheet.pdf"), "--badge-dir", dir])).toThrow();
    expect(fs.existsSync(path.join(dir, "sheet.pdf"))).toBe(false);
  });

  it.each([
    ["24 names", (d: typeof sheet) => ({ ...d, badges: d.badges.slice(0, 24) }), /25 distinct badge names/],
    ["a duplicate name", (d: typeof sheet) => ({ ...d, badges: [...d.badges.slice(0, 24), d.badges[0]] }), /25 distinct badge names/],
    ["a curly apostrophe", (d: typeof sheet) => ({ ...d, badges: d.badges.map((b) => b.replace("'", "’")) }), /plain characters only/],
    ["a caption too long for its cell", (d: typeof sheet) => ({ ...d, badges: d.badges.map((b, i) => i === 0 ? "A Very Long Badge Name For A Small Cell" : b) }), /Caption too long/],
  ])("refuses a sheet with %s", (_label, change, error) => {
    const out = path.join(tmp(), "sheet.pdf");
    expect(() => build(["--out", out, "--sheet", sheetWith(change)])).toThrow(error);
    expect(fs.existsSync(out)).toBe(false);
  });

  it.each([[["--out"]], [["--out", "--badge-dir", "x"]], [["--badge-dir"]], [["--colour", "x"]]])(
    "refuses bad arguments %j instead of overwriting the committed sheet", (args) => {
      const before = fs.statSync(committed).mtimeMs;
      expect(() => build(args)).toThrow(/needs a value|Unknown argument/);
      expect(fs.statSync(committed).mtimeMs).toBe(before);
    });

  it("every NC book page offers the download, with the size and matching instruction", () => {
    for (const portal of NC_PORTALS) {
      const html = renderToStaticMarkup(<NcPortalPage portal={portal} />);
      expect(html).toContain(`href="${NC_STICKER_SHEET_PATH}"`);
      expect(html).toContain(`PDF, ${NC_STICKER_SHEET_SIZE}`);
      expect(html).toContain("the number shown at the top of that page");
      expect(html).not.toMatch(/colour/i);
    }
  });

  it("the Neighborhood page links to the sheet and uses Ray's wording", () => {
    const html = renderToStaticMarkup(<NeighborhoodPage />);
    expect(html).toContain(`href="${NC_STICKER_SHEET_PATH}"`);
    expect(html).toContain("48-page coloring book with 25 character developing entries");
  });

  it("describes Book 1 in Ray's words at checkout", () => {
    expect(PRINTED_BOOKS["neighborhood-book-1"].description).toContain("48-page coloring book with 25 character developing entries");
  });
});
