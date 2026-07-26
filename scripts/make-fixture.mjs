// Renders synthetic receipt photos for tests: node scripts/make-fixture.mjs
import sharp from "sharp";

function receiptSvg(lines, width = 520) {
  const lh = 26;
  const height = 60 + lines.length * lh + 40;
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const text = lines
    .map((l, i) => {
      const y = 50 + i * lh;
      if (typeof l === "string") return `<text xml:space="preserve" x="30" y="${y}" font-family="DejaVu Sans Mono, monospace" font-size="19" fill="#222">${esc(l)}</text>`;
      return `<text x="${width / 2}" y="${y}" text-anchor="middle" font-family="DejaVu Sans Mono, monospace" font-size="${l.size ?? 19}" font-weight="${l.bold ? 700 : 400}" fill="#111">${esc(l.c)}</text>`;
    })
    .join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#fbfaf6"/>${text}</svg>`;
}

const row = (l, r) => l.padEnd(32 - r.length) + r;
const grocery = [
  { c: "TRADER JOE'S", bold: true, size: 26 },
  { c: "1200 Ponce de Leon Ave NE" },
  { c: "Atlanta, GA 30306" },
  { c: "(404) 555-0182" },
  "",
  row("BANANAS ORGANIC", "1.99"),
  row("GREEK YOGURT PLAIN", "5.49"),
  row("2 @ 3.29", ""),
  row("SOURDOUGH BREAD", "6.58"),
  row("CHICKEN BREAST BNLS", "11.87"),
  row("ADVIL 200MG 100CT", "12.99"),
  row("SPARKLING WATER 12PK", "4.99"),
  "",
  row("SUBTOTAL", "43.91"),
  row("TAX", "2.13"),
  row("TOTAL", "46.04"),
  "",
  row("VISA ************4417", "46.04"),
  "",
  { c: "12/14/2026  6:42 PM" },
  { c: "Returns accepted within 30 days" },
  { c: "THANK YOU!" },
];

const svg = receiptSvg(grocery);
// Slightly tilted on a darker "table", like a phone photo.
await sharp(Buffer.from(svg))
  .rotate(2.5, { background: "#5b5148" })
  .extend({ top: 40, bottom: 40, left: 60, right: 60, background: "#5b5148" })
  .jpeg({ quality: 88 })
  .toFile("tests/fixtures/grocery.jpg");
console.log("wrote tests/fixtures/grocery.jpg");
