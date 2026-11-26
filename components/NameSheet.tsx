"use client";

import { ChevronRight, Loader2 } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { type Choice, PickList } from "@/components/PickList";
import { Sheet } from "@/components/Sheet";
import { toast } from "@/components/Toaster";

type Result = { ok: true } | { ok: false; error: string };

/**
 * Edit button and sheet for something Claude named: change the name, or say
 * it's the same as another one. Combining asks once more, since it can't be
 * undone from a toast.
 */
export function NameSheet({
  kind,
  name: saved,
  others,
  combineNote,
  onRename,
  onCombine,
  children,
}: {
  kind: "store" | "item";
  name: string;
  others: Choice[];
  /** What combining does, after "X becomes part of Y." */
  combineNote: string;
  onRename: (name: string) => Promise<Result>;
  onCombine: (intoId: string) => Promise<Result>;
  children?: React.ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"edit" | "pick" | Choice>("edit");
  const [name, setName] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const picked = typeof step === "object" ? step : null;

  const show = () => {
    setName(saved);
    setStep("edit");
    setError(null);
    setOpen(true);
  };
  const run = (job: () => Promise<Result>, done: () => void) =>
    start(async () => {
      setError(null);
      const r = await job();
      // A redirect (after combining) resolves with nothing: the page is already changing.
      if (r && !r.ok) setError(r.error);
      else done();
    });
  const rename = () => {
    if (name.trim() === saved) return setOpen(false);
    run(
      () => onRename(name),
      () => {
        setOpen(false);
        toast({ message: `Renamed to ${name.trim()}`, action: { label: "Undo", run: async () => void (await onRename(saved)) } });
      },
    );
  };

  return (
    <>
      <button type="button" className="btn-secondary" aria-haspopup="dialog" onClick={show}>
        Edit
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={step === "edit" ? `Edit ${kind}` : picked ? `Combine with ${picked.name}?` : `Same ${kind} as…`}
        description={picked ? `${saved} becomes part of ${picked.name}. ${combineNote}` : undefined}
        footer={
          step === "edit" ? (
            <button type="submit" form={`${id}-form`} className="btn-primary h-12 w-full text-body" disabled={pending || !name.trim()}>
              {pending && <Loader2 size={16} className="animate-spin" aria-hidden />} Save
            </button>
          ) : (
            <div className="flex gap-2">
              <button type="button" className="btn-secondary flex-1" onClick={() => setStep(picked ? "pick" : "edit")}>
                Back
              </button>
              {picked && (
                <button type="button" className="btn-primary flex-1" disabled={pending} onClick={() => run(() => onCombine(picked.id), () => setOpen(false))}>
                  {pending && <Loader2 size={16} className="animate-spin" aria-hidden />} Combine
                </button>
              )}
            </div>
          )
        }
      >
        {step === "edit" && (
          <div className="space-y-6">
            <form
              id={`${id}-form`}
              onSubmit={(e) => {
                e.preventDefault();
                rename();
              }}
            >
              <label className="label" htmlFor={`${id}-name`}>
                Name
              </label>
              <input id={`${id}-name`} className="input" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
            </form>
            {others.length > 0 && (
              <button type="button" onClick={() => setStep("pick")} className="flex min-h-12 w-full items-center gap-3 rounded-2xl bg-surface-2 px-4 text-left text-body">
                <span className="flex-1">Same {kind} as another</span>
                <ChevronRight size={18} className="text-ink-3" aria-hidden />
              </button>
            )}
            {children}
          </div>
        )}
        {step === "pick" && <PickList choices={others} label={`Search ${kind}s`} onPick={setStep} />}
        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad">
            {error}
          </p>
        )}
      </Sheet>
    </>
  );
}
