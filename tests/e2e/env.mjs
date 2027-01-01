import { existsSync } from "node:fs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const url = new URL(process.env.DATABASE_URL ?? "postgresql://receipts:receipts@127.0.0.1:54329/receipts");
if (!["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("e2e tests only run against a local Postgres");

/** The server's own database, used only to create and drop the test one. */
export const adminUrl = url.href;
export const DB_NAME = "receipts_e2e";
url.pathname = `/${DB_NAME}`;

/** Another port with E2E_PORT, when something else on this computer has this one. The browser and the made-up bank come after it. */
const port = Number(process.env.E2E_PORT || 3200);
export const ORIGIN = `http://localhost:${port}`;
export const BROWSER_PORT = port + 1;
export const PLAID_PORT = port + 99;

export const e2eEnv = {
  ...process.env,
  DATABASE_URL: url.href,
  APP_URL: ORIGIN,
  PORT: String(port),
  HOSTNAME: "127.0.0.1",
  BETTER_AUTH_SECRET: "e2e-only-secret-e2e-only-secret-e2e",
  UPLOAD_DIR: `${process.cwd()}/data/e2e/uploads`,
  AI_PROVIDER: "off",
  // tests/e2e/plaid.ts stands in for Plaid.
  PLAID_CLIENT_ID: "e2e-client",
  PLAID_SECRET: "e2e-secret",
  PLAID_TOKEN_KEY: "e2e-only-token-key-e2e-only-token-key",
  PLAID_ENV: `http://127.0.0.1:${PLAID_PORT}`,
};
