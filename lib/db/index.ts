import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/lib/env";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { __receiptPool?: Pool; __receiptDb?: Db };

/** One pool per process, reused across hot reloads in development. */
export function getPool(): Pool {
  if (!globalForDb.__receiptPool) {
    globalForDb.__receiptPool = new Pool({
      connectionString: env.databaseUrl,
      max: Number(process.env.DB_POOL_MAX ?? 10),
      idleTimeoutMillis: 30_000,
    });
  }
  return globalForDb.__receiptPool;
}

export function getDb(): Db {
  if (!globalForDb.__receiptDb) {
    globalForDb.__receiptDb = drizzle(getPool(), { schema });
  }
  return globalForDb.__receiptDb;
}

/** Lazy proxy so importing this module never opens a connection (e.g. during `next build`). */
export const db: Db = new Proxy({} as Db, {
  get(_target, prop, receiver) {
    return Reflect.get(getDb(), prop, receiver);
  },
});

export { schema };
