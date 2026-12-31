import type { NextConfig } from "next";
import { STATIC_SECURITY_HEADERS } from "./lib/security-headers";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // Which build this is, the same in the pages and the server (`npm run build` makes one up). See lib/client/version.ts.
  env: { APP_VERSION: process.env.APP_VERSION ?? "dev" },
  reactStrictMode: true,
  // Native or subprocess-spawning packages stay out of the bundle.
  serverExternalPackages: [
    "sharp",
    "pg",
    "@anthropic-ai/claude-agent-sdk",
    "web-push",
    "imapflow",
    "mailparser",
    "unpdf",
  ],
  // Opens iPhone photos. Only a thread asks for it (lib/images.ts), which the build doesn't notice.
  outputFileTracingIncludes: { "/*": ["node_modules/heic-decode/*.js*", "node_modules/libheif-js/*.js*", "node_modules/libheif-js/libheif-wasm/libheif-bundle.js"] },
  images: { unoptimized: true },
  experimental: {
    // Multi-page receipts arrive as one multipart request through proxy.ts.
    proxyClientMaxBodySize: "80mb",
    serverActions: { bodySizeLimit: "2mb" },
  },
  async headers() {
    return [
      { source: "/:path*", headers: STATIC_SECURITY_HEADERS },
      // Not content-hashed, so a week rather than immutable.
      { source: "/fonts/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }] },
    ];
  },
};

export default nextConfig;
