// Renders the PWA icons from one SVG. Run: node scripts/make-icons.mjs
// components/Launch.tsx draws the same icon: change both, then run scripts/make-launch-images.mjs.
import sharp from "sharp";

const glyph = (scale) => `
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <path d="M158 104h196a14 14 0 0 1 14 14v290l-28-18-28 18-28-18-28 18-28-18-28 18-28-18-28 18V118a14 14 0 0 1 14-14z"
      fill="#ffffff"/>
    <rect x="198" y="160" width="116" height="16" rx="8" fill="#2b5fd0" opacity="0.85"/>
    <rect x="198" y="204" width="80" height="16" rx="8" fill="#2b5fd0" opacity="0.45"/>
    <rect x="198" y="248" width="116" height="16" rx="8" fill="#2b5fd0" opacity="0.45"/>
    <rect x="198" y="304" width="116" height="22" rx="11" fill="#2b5fd0"/>
  </g>`;

const icon = (rounded, scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#5b8def"/><stop offset="1" stop-color="#2b5fd0"/></linearGradient></defs>
  <rect width="512" height="512" rx="${rounded ? 112 : 0}" fill="url(#g)"/>
  ${glyph(scale)}
</svg>`;

const out = [
  ["public/icons/icon-192.png", 192, icon(true, 1)],
  ["public/icons/icon-512.png", 512, icon(true, 1)],
  ["public/icons/maskable-512.png", 512, icon(false, 0.78)],
  ["public/icons/apple-touch-icon.png", 180, icon(false, 0.9)],
  ["public/icons/badge-96.png", 96, icon(true, 1)],
];
for (const [file, size, svg] of out) {
  await sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9 }).toFile(file);
  console.log("wrote", file);
}
await sharp(Buffer.from(icon(true, 1))).resize(48, 48).png().toFile("app/icon.png");
console.log("wrote app/icon.png");
