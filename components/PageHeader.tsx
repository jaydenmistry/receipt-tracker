import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { CollapsingTitle } from "@/components/CollapsingTitle";

/** On a computer the sidebar already leads everywhere More does. */
export const inSidebar = (href: string) => (href === "/more" ? "lg:hidden" : "");

export function PageHeader({
  title,
  subtitle,
  actions,
  back,
}: {
  title: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <CollapsingTitle title={title} back={back}>
      <header className="mx-auto flex max-w-5xl flex-wrap items-end justify-between gap-x-4 gap-y-3 px-4 pt-[calc(env(safe-area-inset-top)+1.25rem)] pb-4 sm:px-6 lg:pt-10">
        {/* With large text the buttons drop under the title instead of covering it. */}
        <div className="min-w-0 flex-[1_1_9rem]">
          {back && (
            <Link href={back.href} data-nav="back" className={`pressable -ml-1.5 mb-1 inline-flex min-h-11 items-center gap-0.5 rounded-lg pr-2 text-body text-accent ${inSidebar(back.href)}`}>
              <ChevronLeft size={22} aria-hidden /> {back.label}
            </Link>
          )}
          <h1 className="text-large-title tracking-[-0.022em] text-balance">{title}</h1>
          {subtitle && <p className="mt-1 text-callout text-ink-2">{subtitle}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </header>
    </CollapsingTitle>
  );
}

/** The page's content column. `narrow` keeps lists and forms to a readable width, left-aligned under the title. */
export function PageBody({ children, className = "", narrow = false }: { children: React.ReactNode; className?: string; narrow?: boolean }) {
  if (narrow)
    return (
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <div className={`max-w-2xl ${className}`}>{children}</div>
      </div>
    );
  return <div className={`mx-auto max-w-5xl px-4 sm:px-6 ${className}`}>{children}</div>;
}
