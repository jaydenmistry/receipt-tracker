import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import { preload } from "react-dom";
import { Launch } from "@/components/Launch";
import { PhoneTextSize } from "@/components/PhoneTextSize";
import { ServiceWorker } from "@/components/ServiceWorker";
import { THEME_COLOR } from "@/lib/appearance";
import { LAUNCH_SCRIPT, startupImages } from "@/lib/launch";
import { getCurrentUser } from "@/lib/session";
import { CHOSEN, PHONE, textScale } from "@/lib/text-size";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Receipts", template: "%s · Receipts" },
  description: "The household receipt tracker",
  applicationName: "Receipts",
  appleWebApp: { capable: true, title: "Receipts", statusBarStyle: "default", startupImage: startupImages() },
  formatDetection: { telephone: false },
  icons: {
    icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  robots: { index: false, follow: false },
  other: {
    // Chrome on Android: follow the phone's own text size. See lib/text-size.ts.
    "text-scale": "scale",
    // Next only writes the newer name without "apple-", which iPhones may not take for the launch images.
    "apple-mobile-web-app-capable": "yes",
  },
};

/** The browser chrome follows the person's appearance setting, or the device when they haven't picked one. */
export async function generateViewport(): Promise<Viewport> {
  const appearance = (await getCurrentUser())?.appearance ?? "system";
  return {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
    // Known before the styles are there, so a page in dark mode doesn't start out white.
    colorScheme: appearance === "system" ? "light dark" : appearance,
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
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // The theme is set here, on the server, so the first paint is already right:
  // no flash, and no inline script for the CSP to allow.
  const appearance = (await getCurrentUser())?.appearance ?? "system";
  const jar = await cookies();
  // Asked for with the page rather than once the styles are in: the launch screen's name is drawn with it.
  preload("/fonts/sf-pro.woff2", { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  const scale = textScale(jar.get(CHOSEN)?.value, jar.get(PHONE)?.value);
  return (
    // The launch screen's script marks <html> before React gets here.
    <html lang="en" data-theme={appearance} suppressHydrationWarning style={{ "--text-scale": scale } as React.CSSProperties}>
      <head>
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: LAUNCH_SCRIPT }} />
      </head>
      <body className="antialiased">
        <Launch />
        {children}
        <PhoneTextSize />
        <ServiceWorker />
      </body>
    </html>
  );
}
