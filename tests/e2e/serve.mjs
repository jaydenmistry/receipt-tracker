// Fresh database, migrations, then the production build on :3200.
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import pg from "pg";
import { adminUrl, DB_NAME, e2eEnv } from "./env.mjs";

const app = ".next/standalone";
if (!existsSync(`${app}/server.js`)) throw new Error("no production build: run `npm run test:e2e`, which builds first");

const admin = new pg.Client({ connectionString: adminUrl });
await admin.connect();
await admin.query(`drop database if exists ${DB_NAME} with (force)`);
await admin.query(`create database ${DB_NAME}`);
await admin.end();

rmSync("data/e2e/uploads", { recursive: true, force: true });
mkdirSync("data/e2e/uploads", { recursive: true });
execFileSync("npx", ["tsx", "scripts/migrate.ts"], { env: e2eEnv, stdio: "inherit" });

cpSync("public", `${app}/public`, { recursive: true });
cpSync(".next/static", `${app}/.next/static`, { recursive: true });
const server = spawn(process.execPath, ["server.js"], { cwd: app, env: e2eEnv, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill());
server.on("exit", (code) => process.exit(code ?? 0));
