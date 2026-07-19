import path from "node:path";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { CATEGORY_PRESET } from "@/lib/categories-preset";
import * as schema from "./schema";

/**
 * Applies pending migrations, then seeds the category preset on an empty
 * database. Runs in the app container's entrypoint before the server starts.
 */
export async function runMigrations(databaseUrl: string, migrationsFolder: string) {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    const db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder });
    const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.categories);
    if (n === 0) {
      let order = 0;
      for (const top of CATEGORY_PRESET) {
        const [parent] = await db
          .insert(schema.categories)
          .values({ name: top.name, slug: top.slug, icon: top.icon, color: top.color, taxType: top.taxType ?? null, sortOrder: order++ })
          .returning({ id: schema.categories.id });
        let childOrder = 0;
        for (const child of top.children ?? []) {
          await db.insert(schema.categories).values({
            name: child.name,
            slug: child.slug,
            icon: child.icon ?? top.icon,
            color: top.color,
            parentId: parent!.id,
            taxType: child.taxType ?? top.taxType ?? null,
            sortOrder: childOrder++,
          });
        }
      }
      console.log(`[migrate] seeded ${CATEGORY_PRESET.length} categories`);
    }
  } finally {
    await pool.end();
  }
}

export function defaultMigrationsFolder(): string {
  return process.env.MIGRATIONS_DIR ?? path.join(process.cwd(), "drizzle");
}
