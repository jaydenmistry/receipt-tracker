"use client";

import { Trouble } from "@/components/Trouble";
import "./globals.css";

/** Not even the outermost layout could be shown, so this brings its own page. Light or dark follows the device. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body className="antialiased">
        <title>Receipts</title>
        <Trouble retry={retry} />
      </body>
    </html>
  );
}
