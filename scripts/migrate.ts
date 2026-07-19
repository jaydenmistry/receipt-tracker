import { defaultMigrationsFolder, runMigrations } from "@/lib/db/migrate";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("[migrate] DATABASE_URL is not set");
  process.exit(1);
}
runMigrations(url, defaultMigrationsFolder())
  .then(() => console.log("[migrate] up to date"))
  .catch((err) => {
    console.error("[migrate] failed:", err);
    process.exit(1);
  });
