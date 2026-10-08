import { PDFDocument, type PDFFont, type PDFPage, StandardFonts, rgb } from "pdf-lib";
import { toWinAnsi } from "@/lib/email/text-pdf";

/** US Letter, in points. */
export const PAGE = { w: 612, h: 792, margin: 54 };

export const INK = rgb(0.07, 0.09, 0.15);
export const INK2 = rgb(0.36, 0.4, 0.47);
export const INK3 = rgb(0.58, 0.62, 0.68);
export const LINE = rgb(0.89, 0.91, 0.94);
export const ACCENT = rgb(0.06, 0.46, 0.43);

export interface TableColumn {
  header: string;
  /** Share of the content width. */
  width: number;
  align?: "left" | "right";
  /** Draws a bar (value 0–1) instead of text. */
  bar?: boolean;
}

/** A cursor over pages: text wraps, tables break across pages, footers get page numbers. */
export class Layout {
  page!: PDFPage;
  y = 0;
  readonly contentW = PAGE.w - PAGE.margin * 2;

  private constructor(
    readonly doc: PDFDocument,
    readonly font: PDFFont,
    readonly bold: PDFFont,
    private readonly footer: string,
  ) {}

  static async create(title: string, footer: string): Promise<Layout> {
    const doc = await PDFDocument.create();
    doc.setTitle(toWinAnsi(title));
    doc.setCreator("Receipts");
    doc.setProducer("Receipts");
    const l = new Layout(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold), toWinAnsi(footer));
    l.newPage();
    return l;
  }

  newPage(): void {
    this.page = this.doc.addPage([PAGE.w, PAGE.h]);
    this.y = PAGE.h - PAGE.margin;
  }

  /** Room for `h` more points on this page, or start a new one. */
  ensure(h: number): void {
    if (this.y - h < PAGE.margin + 18) this.newPage();
  }

  width(text: string, size: number, bold = false): number {
    return (bold ? this.bold : this.font).widthOfTextAtSize(toWinAnsi(text), size);
  }

  /** Cut to fit `max` points, with an ellipsis. */
  fit(text: string, size: number, max: number, bold = false): string {
    let t = toWinAnsi(text);
    if (this.width(t, size, bold) <= max) return t;
    while (t.length > 1 && this.width(`${t}...`, size, bold) > max) t = t.slice(0, -1);
    return `${t.trimEnd()}...`;
  }

  wrap(text: string, size: number, max: number, bold = false): string[] {
    const lines: string[] = [];
    for (const para of toWinAnsi(text).split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (this.width(next, size, bold) <= max || !line) line = next;
        else {
          lines.push(line);
          line = word;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  draw(text: string, x: number, y: number, size: number, opts: { bold?: boolean; color?: ReturnType<typeof rgb> } = {}): void {
    this.page.drawText(toWinAnsi(text), { x, y, size, font: opts.bold ? this.bold : this.font, color: opts.color ?? INK });
  }

  title(text: string, sub?: string): void {
    this.draw(text, PAGE.margin, this.y - 22, 22, { bold: true });
    this.y -= 30;
    if (sub) {
      for (const line of this.wrap(sub, 10, this.contentW)) {
        this.draw(line, PAGE.margin, this.y - 10, 10, { color: INK2 });
        this.y -= 14;
      }
    }
    this.y -= 14;
  }

  heading(text: string, right?: string): void {
    this.ensure(48);
    this.y -= 8;
    this.draw(text, PAGE.margin, this.y - 13, 13, { bold: true });
    if (right) this.draw(right, PAGE.margin + this.contentW - this.width(right, 11, true), this.y - 13, 11, { bold: true });
    this.y -= 22;
  }

  paragraph(text: string, opts: { size?: number; color?: ReturnType<typeof rgb> } = {}): void {
    const size = opts.size ?? 10;
    for (const line of this.wrap(text, size, this.contentW)) {
      this.ensure(size + 4);
      this.draw(line, PAGE.margin, this.y - size, size, { color: opts.color ?? INK2 });
      this.y -= size + 4;
    }
    this.y -= 6;
  }

  /** Big numbers side by side. */
  stats(items: { label: string; value: string }[]): void {
    this.ensure(52);
    const w = this.contentW / items.length;
    items.forEach((it, i) => {
      const x = PAGE.margin + i * w;
      this.draw(it.label, x, this.y - 10, 9, { color: INK2 });
      this.draw(it.value, x, this.y - 32, 18, { bold: true });
    });
    this.y -= 52;
  }

  table(columns: TableColumn[], rows: (string | number)[][], opts: { boldLast?: boolean; size?: number } = {}): void {
    const size = opts.size ?? 9.5;
    const rowH = size + 8;
    const total = columns.reduce((s, c) => s + c.width, 0);
    const xs: number[] = [];
    let x = PAGE.margin;
    for (const c of columns) {
      xs.push(x);
      x += (c.width / total) * this.contentW;
    }
    const colW = (i: number) => (columns[i]!.width / total) * this.contentW;
    // Left-aligned text after a right-aligned column needs a gap, or "1" and "Jul 9" run together.
    const pad = (i: number) => (i > 0 && columns[i - 1]!.align === "right" && columns[i]!.align !== "right" ? 10 : 0);
    const header = () => {
      this.ensure(rowH * 2);
      columns.forEach((c, i) => {
        if (c.bar) return;
        const t = this.fit(c.header, size - 1, colW(i) - 6 - pad(i), true);
        const tx = c.align === "right" ? xs[i]! + colW(i) - this.width(t, size - 1, true) : xs[i]! + pad(i);
        this.draw(t, tx, this.y - size, size - 1, { bold: true, color: INK2 });
      });
      this.y -= rowH;
      this.page.drawLine({ start: { x: PAGE.margin, y: this.y + 4 }, end: { x: PAGE.margin + this.contentW, y: this.y + 4 }, thickness: 0.75, color: LINE });
    };
    header();
    rows.forEach((row, ri) => {
      if (this.y - rowH < PAGE.margin + 18) {
        this.newPage();
        header();
      }
      const bold = opts.boldLast && ri === rows.length - 1;
      if (bold) this.page.drawLine({ start: { x: PAGE.margin, y: this.y + 3 }, end: { x: PAGE.margin + this.contentW, y: this.y + 3 }, thickness: 0.75, color: INK3 });
      columns.forEach((c, i) => {
        const v = row[i];
        if (c.bar) {
          const f = typeof v === "number" ? Math.max(0, Math.min(1, v)) : 0;
          if (f > 0) this.page.drawRectangle({ x: xs[i]! + 4, y: this.y - size + 1, width: Math.max(1.5, (colW(i) - 8) * f), height: size - 3, color: ACCENT });
          return;
        }
        const t = this.fit(String(v ?? ""), size, colW(i) - 6 - pad(i), bold);
        const tx = c.align === "right" ? xs[i]! + colW(i) - this.width(t, size, bold) : xs[i]! + pad(i);
        this.draw(t, tx, this.y - size, size, { bold });
      });
      this.y -= rowH;
    });
    this.y -= 10;
  }

  async finish(): Promise<Buffer> {
    const pages = this.doc.getPages();
    pages.forEach((p, i) => {
      const n = `Page ${i + 1} of ${pages.length}`;
      p.drawText(this.footer, { x: PAGE.margin, y: PAGE.margin - 24, size: 8, font: this.font, color: INK3 });
      p.drawText(n, { x: PAGE.w - PAGE.margin - this.font.widthOfTextAtSize(n, 8), y: PAGE.margin - 24, size: 8, font: this.font, color: INK3 });
    });
    return Buffer.from(await this.doc.save());
  }
}
