/**
 * A small .xlsx writer: inline strings, dollars, dates and links, a frozen
 * header row with filters. Enough for receipts; no dependency beyond yazl.
 */
import { ZipFile } from "yazl";

export type ColumnType = "text" | "money" | "date" | "number" | "link";

export interface Column {
  header: string;
  type: ColumnType;
  /** Width in characters. */
  width?: number;
}

/** money: cents. date: YYYY-MM-DD. link: { url, label }. */
export type XCell = string | number | null | undefined | { url: string; label: string };

export interface Sheet {
  name: string;
  columns: Column[];
  rows: XCell[][];
  /** Bold rows (e.g. totals), by index into `rows`. */
  boldRows?: number[];
}

const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

// Style ids into cellXfs below.
const S = { header: 1, money: 2, date: 3, link: 4, bold: 5, boldMoney: 6, number: 0 } as const;

function esc(s: string): string {
  return (
    s
      // Characters XML 1.0 can't carry at all.
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
  );
}

export function colName(i: number): string {
  let n = i + 1;
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Excel's day number for a YYYY-MM-DD date (1900 date system). */
export function excelDate(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000 + 25569;
}

export function safeSheetName(name: string, taken: Set<string>): string {
  const base = name.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Sheet";
  let out = base;
  for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${base.slice(0, 31 - String(n).length - 1)} ${n}`;
  taken.add(out.toLowerCase());
  return out;
}

function inline(ref: string, text: string, style = 0): string {
  return `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
}

function cell(ref: string, col: Column, v: XCell, bold: boolean): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "object") {
    // A formula so it works without per-sheet relationship parts; the cached value shows until recalculated.
    const url = v.url.replace(/"/g, "%22");
    const label = v.label.replace(/"/g, "'");
    return `<c r="${ref}" t="str" s="${S.link}"><f>${esc(`HYPERLINK("${url}","${label}")`)}</f><v>${esc(label)}</v></c>`;
  }
  switch (col.type) {
    case "money":
      return typeof v === "number" ? `<c r="${ref}" s="${bold ? S.boldMoney : S.money}"><v>${v / 100}</v></c>` : inline(ref, String(v), bold ? S.bold : 0);
    case "date": {
      const d = typeof v === "string" ? excelDate(v) : null;
      return d === null ? inline(ref, String(v), bold ? S.bold : 0) : `<c r="${ref}" s="${S.date}"><v>${d}</v></c>`;
    }
    case "number":
      return typeof v === "number" ? `<c r="${ref}"${bold ? ` s="${S.bold}"` : ""}><v>${v}</v></c>` : inline(ref, String(v), bold ? S.bold : 0);
    default:
      return inline(ref, String(v), bold ? S.bold : 0);
  }
}

function sheetXml(sheet: Sheet): string {
  const lastCol = colName(Math.max(0, sheet.columns.length - 1));
  const bold = new Set(sheet.boldRows ?? []);
  const cols = sheet.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? (c.type === "money" ? 12 : c.type === "date" ? 11 : 18)}" customWidth="1"/>`).join("");
  const header = `<row r="1">${sheet.columns.map((c, i) => inline(`${colName(i)}1`, c.header, S.header)).join("")}</row>`;
  const rows = sheet.rows.map((row, ri) => {
    const r = ri + 2;
    return `<row r="${r}">${sheet.columns.map((c, ci) => cell(`${colName(ci)}${r}`, c, row[ci], bold.has(ri))).join("")}</row>`;
  });
  const lastRow = sheet.rows.length + 1;
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<worksheet xmlns="${NS}" xmlns:r="${REL_NS}">` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<cols>${cols}</cols>` +
    `<sheetData>${header}${rows.join("")}</sheetData>` +
    (sheet.rows.length ? `<autoFilter ref="A1:${lastCol}${lastRow}"/>` : "") +
    `</worksheet>`
  );
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${NS}">
<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd"/></numFmts>
<fonts count="3"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><u/><sz val="11"/><color rgb="FF2B5FD0"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="7">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/** The workbook as a zip (an .xlsx file is one). */
export function xlsxZip(sheets: Sheet[]): ZipFile {
  const zip = new ZipFile();
  const taken = new Set<string>();
  const named = sheets.map((s) => ({ ...s, name: safeSheetName(s.name, taken) }));
  const add = (path: string, body: string) => zip.addBuffer(Buffer.from(body, "utf8"), path, { mtime: new Date(0) });

  add(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      named.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
      `</Types>`,
  );
  add(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  const filters = named
    .map((s, i) => (s.rows.length ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(s.name.replace(/'/g, "''"))}'!$A$1:$${colName(Math.max(0, s.columns.length - 1))}$${s.rows.length + 1}</definedName>` : ""))
    .join("");
  add(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="${NS}" xmlns:r="${REL_NS}"><sheets>` +
      named.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") +
      `</sheets>${filters ? `<definedNames>${filters}</definedNames>` : ""}</workbook>`,
  );
  add(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      named.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
      `<Relationship Id="rId${named.length + 1}" Type="${REL_NS}/styles" Target="styles.xml"/></Relationships>`,
  );
  add("xl/styles.xml", STYLES);
  named.forEach((s, i) => add(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)));
  zip.end();
  return zip;
}

export async function zipToBuffer(zip: ZipFile): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of zip.outputStream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

export async function buildXlsx(sheets: Sheet[]): Promise<Buffer> {
  return zipToBuffer(xlsxZip(sheets));
}
