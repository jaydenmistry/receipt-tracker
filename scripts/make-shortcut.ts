import { writeFileSync } from "node:fs";
import { plist, UNSIGNED } from "@/lib/shortcut/file";

/**
 * Writes the iPhone Shortcut for signing: iPhones only take ones signed by
 * Apple, and only a Mac can ask for that.
 *   npx tsx scripts/make-shortcut.ts
 *   shortcuts sign --mode anyone --input unsigned.shortcut --output add-to-receipts.shortcut      on a Mac
 * The signed one goes next to it in public/shortcut, where Settings links to it, and the unsigned one's sha256 in
 * tests/shortcut.test.ts.
 */
writeFileSync(UNSIGNED, plist());
console.log("wrote", UNSIGNED);
