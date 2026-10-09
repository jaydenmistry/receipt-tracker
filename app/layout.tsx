import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { ServiceWorker } from "@/components/ServiceWorker";
import { THEME_COLOR } from "@/lib/appearance";
import { getCurrentUser } from "@/lib/session";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Receipts", template: "%s · Receipts" },
  description: "The household receipt tracker",
  applicationName: "Receipts",
  appleWebApp: { capable: true, title: "Receipts", statusBarStyle: "default" },
  formatDetection: { telephone: false },
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  robots: { index: false, follow: false },
};

/** The browser chrome follows the person's appearance setting, or the device when they haven't picked one. */
export async function generateViewport(): Promise<Viewport> {
  const appearance = (await getCurrentUser())?.appearance ?? "system";
  return {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
    themeColor:
      appearance === "system"
        ? [
            { media: "(prefers-color-scheme: light)", color: THEME_COLOR.light },
            { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.dark },
          ]
        : THEME_COLOR[appearance],
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading headers makes every page dynamic, which the per-request CSP nonce requires.
  await headers();
  // The theme is set here, on the server, so the first paint is already right:
  // no flash, and no inline script for the CSP to allow.
  const appearance = (await getCurrentUser())?.appearance ?? "system";
  return (
    <html lang="en" data-theme={appearance}>
      <body className="antialiased">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
