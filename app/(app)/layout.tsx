import { and, eq, isNull, sql } from "drizzle-orm";
import { AppShell } from "@/components/AppShell";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [{ n } = { n: 0 }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.receipts)
    .where(and(eq(schema.receipts.status, "needs_review"), isNull(schema.receipts.deletedAt)));
  return (
    <AppShell user={{ name: user.name, role: user.role, color: user.color }} reviewCount={user.role === "viewer" ? 0 : n}>
      {children}
    </AppShell>
  );
}
