import Link from "next/link";
import { PageBody, PageHeader } from "@/components/PageHeader";

/** Ours rather than the built-in one, whose inline styles the security headers block. */
export default function NotFound() {
  return (
    <>
      <PageHeader title="Not here any more" />
      <PageBody>
        <p className="text-body text-ink-2">It may have been deleted, or it belongs to someone who keeps it private.</p>
        <Link href="/" className="btn-secondary mt-5">
          Go to Home
        </Link>
      </PageBody>
    </>
  );
}
