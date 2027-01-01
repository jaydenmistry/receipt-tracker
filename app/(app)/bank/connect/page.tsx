import { Building2, Check, EyeOff, KeyRound, Loader2, RotateCcw } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { env } from "@/lib/env";
import { finishLinks, listConnections, toSetUp } from "@/lib/plaid/connections";
import { requireUser } from "@/lib/session";
import { AutoRefresh } from "../../receipts/[id]/AutoRefresh";
import { ConnectButton } from "./ConnectButton";
import { SetupForm } from "./SetupForm";

export const metadata = { title: "Connect a bank" };

/** Before leaving for the bank, and where Plaid sends people back to. */
export default async function ConnectPage({ searchParams }: { searchParams: Promise<{ back?: string; for?: string }> }) {
  const user = await requireUser("member");
  if (!env.plaid) notFound();
  const { back, for: what } = await searchParams;
  /** From Returns: to have refunds noticed, and nothing else. */
  const refunds = what === "refunds";
  let done: Awaited<ReturnType<typeof finishLinks>> | null = null;
  let setup: Awaited<ReturnType<typeof toSetUp>> = null;
  let trouble = false;
  try {
    done = await finishLinks(user.id);
    setup = await toSetUp(user.id);
  } catch (err) {
    console.error(err);
    trouble = true;
  }
  const head = (title: string, subtitle?: string) => <PageHeader title={title} subtitle={subtitle} back={refunds || setup?.forRefunds ? { href: "/returns", label: "Returns" } : { href: "/bank", label: "Bank charges" }} />;

  if (setup)
    return (
      <>
        {head(setup.bank, setup.more ? "There’s something new here. Bring it in?" : setup.forRefunds ? "Connected. Choose where your refunds go." : "Connected. Choose what to bring in.")}
        <PageBody narrow>
          <SetupForm key={setup.id} id={setup.id} more={setup.more} forRefunds={setup.forRefunds} accounts={setup.accounts} />
        </PageBody>
      </>
    );

  if (done?.again)
    return (
      <>
        {head(done.again)}
        <PageBody narrow>
          <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
            <Check size={36} className="text-good" aria-hidden />
            <h2 className="text-headline">Signed in again</h2>
            <p className="text-callout text-ink-2">New charges will show up in a minute or two.</p>
            <Link href="/bank" className="btn-primary mt-2">
              Done
            </Link>
          </div>
        </PageBody>
      </>
    );

  if (back && (trouble || done?.waiting))
    return (
      <>
        {head("Connect a bank")}
        <PageBody narrow>
          <AutoRefresh everyMs={2500} maxMs={60_000} />
          <div role="status" className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
            <Loader2 size={30} className="animate-spin text-accent" aria-hidden />
            <h2 className="text-headline">Finishing up with your bank…</h2>
            <p className="text-callout text-ink-2">If this takes longer than a minute, go back to Bank charges and try again.</p>
          </div>
        </PageBody>
      </>
    );

  const banks = await listConnections(user.id);
  const points = [
    [KeyRound, "You sign in on Plaid, a service most money apps use. Receipts never sees your bank password."],
    [Building2, "Plaid can then read your accounts and charges there. It can’t move money for this app."],
    ...(refunds
      ? ([
          [EyeOff, "We keep refunds, and a charge that takes one back. Anything else you buy is dropped as it comes in, and nobody here sees it."],
          [RotateCcw, "When a store pays for something that was sent back, that return is done. If we aren’t sure what a refund is for, the family is asked."],
        ] as const)
      : ([[EyeOff, "Card charges are shown to the household. Checking and savings accounts stay private to you unless you share them."]] as const)),
  ] as const;
  return (
    <>
      {refunds ? head("Notice refunds", "Connect the card your refunds go to, and nobody has to keep looking.") : head("Connect a bank", "New charges come in by themselves and find their receipts.")}
      <PageBody narrow>
        <div className="space-y-5">
          {back && done?.cancelled && <p className="rounded-2xl bg-warn-soft px-4 py-3 text-callout text-warn">Nothing was connected. You can try again.</p>}
          <ul className="card space-y-4 p-5">
            {points.map(([Icon, text]) => (
              <li key={text} className="flex gap-3 text-callout">
                <Icon size={20} className="mt-0.5 shrink-0 text-accent" aria-hidden /> {text}
              </li>
            ))}
          </ul>
          {banks.length > 0 && (
            <p className="px-1 text-callout text-ink-2">
              Connected already: {banks.map((b) => b.bank).join(", ")}. One sign-in covers every card and account you have at a bank. If one is missing, allow it for Plaid on the bank’s own website, and it comes in here by itself.
            </p>
          )}
          <ConnectButton forRefunds={refunds} />
        </div>
      </PageBody>
    </>
  );
}
