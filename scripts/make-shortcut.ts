import { writeFileSync } from "node:fs";
import { plist, UNSIGNED } from "@/lib/shortcut/file";

/**
 * Writes the iPhone Shortcut for signing, which only a Mac can ask Apple for:
 *   npx tsx scripts/make-shortcut.ts
 * then on the Mac, with the file named what the Shortcut should be called:
 *   shortcuts sign --mode anyone --input "Add to Receipts.shortcut" --output signed.shortcut
 *   LC_ALL=C grep -aoE '[0-9a-f]{32}' signed.shortcut | head -1
 * Signing leaves a copy with Apple, which is the one iPhones add. The second
 * line says what it's called there: that goes in lib/shortcut/link.ts, and the
 * sha256 of what was signed in tests/shortcut.test.ts.
 */
writeFileSync(UNSIGNED, plist());
console.log("wrote", UNSIGNED);
