"use client";

import { Trouble } from "@/components/Trouble";

/** A page that failed. The tab bar around it stays, so there's always a way on. */
export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  return <Trouble retry={retry} />;
}
