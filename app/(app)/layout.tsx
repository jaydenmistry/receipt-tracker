import { AppShell } from "@/components/AppShell";
import { reviewCount } from "@/lib/receipts/queries";
import { requireUser } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const n = user.role === "viewer" ? 0 : await reviewCount(user.id);
  return (
    <AppShell user={{ name: user.name, role: user.role, color: user.color }} reviewCount={n}>
      {children}
    </AppShell>
  );
}
