import { ChevronLeft } from "lucide-react";
import Link from "next/link";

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
    <header className="mx-auto flex max-w-5xl items-end justify-between gap-4 px-4 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-4 sm:px-6 lg:pt-10">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="-ml-1.5 mb-1 inline-flex items-center gap-0.5 rounded-lg py-1 pr-2 text-sm font-medium text-accent hover:underline">
            <ChevronLeft size={18} /> {back.label}
          </Link>
        )}
        <h1 className="truncate text-[28px] font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-ink-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

export function PageBody({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`mx-auto max-w-5xl px-4 sm:px-6 ${className}`}>{children}</div>;
}
