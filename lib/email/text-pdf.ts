import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

/**
 * A plain, printable PDF of an e-receipt's text, so email-only receipts get a
 * page to look at like any other receipt (and go through the same pipeline).
 * Standard fonts only speak WinAnsi, so other characters are mapped or dropped.
 */

const REPLACE: Record<string, string> = {
  "\u00a0": " ", "\u2007": " ", "\u2009": " ", "\u200a": " ", "\u202f": " ",
  "\u200b": "", "\u200c": "", "\u200d": "", "\ufeff": "", "\u00ad": "",
  "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2212": "-",
  "\u2190": "<-", "\u2192": "->", "\u2713": "v", "\u2714": "v", "\u2715": "x",
  // Letters with no decomposable accent.
  "\u0141": "L", "\u0142": "l", "\u0110": "D", "\u0111": "d", "\u0131": "i", "\u0127": "h",
};
// The characters WinAnsi has beyond Latin-1 (pdf-lib encodes these itself).
const WINANSI_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");

export function toWinAnsi(text: string): string {
  let out = "";
  for (const ch of text.normalize("NFC")) {
    if (ch in REPLACE) out += REPLACE[ch];
    else if (ch === "\n" || ch === "\t") out += ch;
    else {
      const code = ch.codePointAt(0)!;
      if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || WINANSI_EXTRA.has(ch)) out += ch;
      else {
        // Accented letters outside Latin-1 lose the accent rather than vanish.
        const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        out += /^[\x20-\x7e]+$/.test(base) ? base : "";
      }
    }
  }
  return out;
}

export async function textToPdf(title: string, body: string, maxPages = 5): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(toWinAnsi(title).slice(0, 200));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const size = 10;
  const lead = 13.5;
  const margin = 48;
  const [width, height] = [612, 792];
  const maxWidth = width - margin * 2;

  const wrap = (line: string, f = font, s = size): string[] => {
    if (line.trim() === "") return [""];
    const words = line.replace(/\t/g, "    ").split(/(\s+)/);
    const out: string[] = [];
    let cur = "";
    for (const w of words) {
      const next = cur + w;
      if (f.widthOfTextAtSize(next, s) <= maxWidth) {
        cur = next;
        continue;
      }
      if (cur.trim()) out.push(cur.trimEnd());
      cur = w.trimStart();
      // A single word wider than the page (long URLs) is cut into pieces.
      while (f.widthOfTextAtSize(cur, s) > maxWidth) {
        let n = cur.length;
        while (n > 1 && f.widthOfTextAtSize(cur.slice(0, n), s) > maxWidth) n--;
        out.push(cur.slice(0, n));
        cur = cur.slice(n);
      }
    }
    if (cur.trim()) out.push(cur.trimEnd());
    return out.length ? out : [""];
  };

  const lines = toWinAnsi(body)
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .split("\n")
    .flatMap((l) => wrap(l));
  const titleLines = wrap(toWinAnsi(title) || "Emailed receipt", bold, 13);

  let page = doc.addPage([width, height]);
  let y = height - margin;
  for (const t of titleLines) {
    page.drawText(t, { x: margin, y: y - 13, size: 13, font: bold, color: rgb(0.07, 0.09, 0.15) });
    y -= 18;
  }
  y -= 8;
  for (const line of lines) {
    if (y - lead < margin) {
      if (doc.getPageCount() >= maxPages) break;
      page = doc.addPage([width, height]);
      y = height - margin;
    }
    if (line) page.drawText(line, { x: margin, y: y - size, size, font, color: rgb(0.15, 0.17, 0.2) });
    y -= lead;
  }
  return Buffer.from(await doc.save());
}
