import sheet from "@/lib/nc-stickers.json";

/**
 * The Neighborhood Chronicles, Book 1 sticker sheet: the 25 colour badges Ray
 * sent on 26 Nov, one per entry, on a single page the parent prints and cuts.
 * The PDF is static (built by scripts/build-nc-sticker-sheet.mjs from
 * public/neighborhood/stickers/01.jpg to 25.jpg and nc-stickers.json), so the
 * download costs no server time however many families fetch it.
 * Rebuild with `npm run build:nc-stickers` after changing a badge or the JSON.
 */
/** Keep this address stable once it is printed in a book or on a QR code. */
export const NC_STICKER_SHEET_PATH = "/neighborhood/nc-book1-stickers.pdf";
/** Shown next to the download for parents on mobile data; a test checks it against the file. */
export const NC_STICKER_SHEET_SIZE = "1.8 MB";
export const NC_STICKER_BADGES: readonly string[] = sheet.badges;
export const ncStickerImagePath = (entry: number) => `/neighborhood/stickers/${String(entry).padStart(2, "0")}.jpg`;
