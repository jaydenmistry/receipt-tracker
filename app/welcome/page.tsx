import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { Welcome } from "./Welcome";

export const metadata: Metadata = { title: "Welcome" };

/** Right after a code: hello, and a way back in if they're ever signed out. */
export default async function WelcomePage() {
  const user = await requireUser();
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 pt-[calc(env(safe-area-inset-top)+2.5rem)] pb-[calc(env(safe-area-inset-bottom)+2.5rem)]">
      <Welcome name={user.name.split(" ")[0]!} />
    </main>
  );
}
