"use client";

import { Trouble } from "@/components/Trouble";

/** The app's own frame couldn't be put together (who's signed in, how many to check). */
export default function AppError({ retry }: { error: unknown; retry: () => void }) {
  return <Trouble retry={retry} />;
}
