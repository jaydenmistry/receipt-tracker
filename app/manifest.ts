import type { MetadataRoute } from "next";
import { LAUNCH_NAVY } from "@/lib/launch";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Receipts",
    short_name: "Receipts",
    description: "Snap a receipt; it gets filed and tracked automatically.",
    start_url: "/?source=pwa",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    // Android draws its own launch screen from these and the icon; ours takes over from it (components/Launch).
    background_color: LAUNCH_NAVY,
    theme_color: LAUNCH_NAVY,
    categories: ["finance", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Add a receipt", short_name: "Add", url: "/scan", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "To check", short_name: "To check", url: "/review", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
    // Android/desktop: share photos & PDFs straight into the app.
    share_target: {
      action: "/share-target",
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        title: "title",
        text: "text",
        files: [{ name: "files", accept: ["image/*", "application/pdf", ".heic", ".heif"] }],
      },
    },
  } as MetadataRoute.Manifest;
}
