/** Build the NC Book 1 sticker sheet PDF from lib/nc-stickers.json and the badge JPEGs. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FLAGS = ["--out", "--badge-dir", "--sheet"];
const args = process.argv.slice(2);
const options = {};
for (let i = 0; i < args.length; i += 2) {
  const [flag, value] = [args[i], args[i + 1]];
  if (!FLAGS.includes(flag)) throw new Error(`Unknown argument: ${flag}`);
  if (!value || value.startsWith("--")) throw new Error(`${flag} needs a value.`);
  options[flag] = value;
}
const outputPath = path.resolve(options["--out"] ?? path.join(root, "public", "neighborhood", "nc-book1-stickers.pdf"));
const badgeDir = path.resolve(options["--badge-dir"] ?? path.join(root, "public", "neighborhood", "stickers"));
const sheet = JSON.parse(fs.readFileSync(path.resolve(options["--sheet"] ?? path.join(root, "lib", "nc-stickers.json")), "utf8"));

// US Letter in points; 5 x 5 grid under a title band.
const PAGE_W = 612, PAGE_H = 792, MARGIN = 30, COLS = 5, ROWS = 5, TITLE_BAND = 74, CAPTION = 14, GAP = 16;
if (sheet.badges.length !== COLS * ROWS || new Set(sheet.badges).size !== sheet.badges.length) {
  throw new Error(`The sheet needs ${COLS * ROWS} distinct badge names.`);
}
// The standard fonts only cover plain characters; a curly apostrophe would fail to draw.
for (const text of [sheet.title, ...sheet.instructions, ...sheet.badges]) {
  if (!/^[\x20-\x7e]+$/.test(text)) throw new Error(`Use plain characters only: ${text}`);
}
// Fixed dates keep the output byte for byte the same on every run, so a test can
// prove the committed PDF matches its sources.
const FIXED_DATE = new Date("2026-12-09T00:00:00Z");

const pdf = await PDFDocument.create();
pdf.setTitle(sheet.title);
pdf.setAuthor("Puen Publishing");
pdf.setProducer("Puen Publishing");
pdf.setCreator("Puen Publishing");
pdf.setCreationDate(FIXED_DATE);
pdf.setModificationDate(FIXED_DATE);
const page = pdf.addPage([PAGE_W, PAGE_H]);
const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
const regular = await pdf.embedFont(StandardFonts.Helvetica);
const ink = rgb(0.17, 0.13, 0.09);
const soft = rgb(0.4, 0.36, 0.32);

page.drawText(sheet.title, { x: MARGIN, y: PAGE_H - MARGIN - 16, size: 16, font: bold, color: ink });
sheet.instructions.forEach((line, i) =>
  page.drawText(line, { x: MARGIN, y: PAGE_H - MARGIN - 36 - i * 13, size: 9.5, font: regular, color: soft }));

const gridTop = PAGE_H - MARGIN - TITLE_BAND;
const cellW = (PAGE_W - 2 * MARGIN) / COLS;
const cellH = (gridTop - MARGIN) / ROWS;
const size = Math.min(cellW, cellH - CAPTION) - GAP;

for (const [i, name] of sheet.badges.entries()) {
  const entry = i + 1;
  const file = path.join(badgeDir, `${String(entry).padStart(2, "0")}.jpg`);
  if (!fs.existsSync(file)) throw new Error(`Badge ${entry} is missing: ${file}`);
  const image = await pdf.embedJpg(fs.readFileSync(file));
  const scale = size / Math.max(image.width, image.height);
  const w = image.width * scale, h = image.height * scale;
  const cellX = MARGIN + (i % COLS) * cellW;
  const cellTop = gridTop - Math.floor(i / COLS) * cellH;
  const centerX = cellX + cellW / 2, centerY = cellTop - 4 - size / 2;
  page.drawImage(image, { x: centerX - w / 2, y: centerY - h / 2, width: w, height: h });
  // Dashed cutting guide around the round badge.
  page.drawEllipse({ x: centerX, y: centerY, xScale: size / 2 + 3, yScale: size / 2 + 3,
    borderColor: soft, borderWidth: 0.6, borderDashArray: [3, 3] });
  const label = `${entry}. ${name}`;
  const labelSize = regular.widthOfTextAtSize(label, 8) > cellW - 4 ? 7 : 8;
  if (regular.widthOfTextAtSize(label, labelSize) > cellW - 4) throw new Error(`Caption too long for its cell: ${label}`);
  page.drawText(label, { x: centerX - regular.widthOfTextAtSize(label, labelSize) / 2,
    y: centerY - size / 2 - 3 - CAPTION + 4, size: labelSize, font: regular, color: ink });
}

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, await pdf.save());
console.log(`Wrote ${outputPath}`);
