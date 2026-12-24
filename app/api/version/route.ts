export const dynamic = "force-dynamic";

/** Which build is running, for pages that were left open across an update. */
export const GET = () => Response.json({ version: process.env.APP_VERSION }, { headers: { "cache-control": "no-store" } });
