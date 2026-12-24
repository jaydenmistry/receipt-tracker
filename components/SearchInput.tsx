"use client";

import { Loader2, Search, X } from "lucide-react";

/** A search field with an X that empties it in one tap. */
export function SearchInput({ value, onChange, busy = false, label, placeholder = label, shortcut = false, className = "" }: { value: string; onChange: (v: string) => void; /** Still looking. */ busy?: boolean; label: string; placeholder?: string; /** Says that "/" goes here, on a computer. */ shortcut?: boolean; className?: string }) {
  const icon = "pointer-events-none absolute inset-y-0 left-3.5 my-auto text-ink-3 transition-opacity duration-150";
  return (
    <div className={`relative ${className}`}>
      {/* The spinner only shows when it takes a moment, so it doesn't flicker with every letter. */}
      <Search size={17} className={`${icon} ${busy ? "opacity-0 delay-300" : ""}`} aria-hidden />
      <Loader2 size={17} className={`${icon} animate-spin ${busy ? "delay-300" : "opacity-0"}`} aria-hidden />
      <input
        type="search"
        name="q"
        aria-label={label}
        placeholder={placeholder}
        enterKeyHint="search"
        autoComplete="off"
        // The browser's own X, where there is one, gives way to ours.
        className={`input pl-10 [&::-webkit-search-cancel-button]:appearance-none ${value ? "pr-11" : ""}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {shortcut && !value && (
        <kbd aria-hidden className="pointer-events-none absolute inset-y-0 right-3 my-auto hidden h-6 items-center rounded-md border border-line px-1.5 font-sans text-footnote text-ink-3 lg:pointer-fine:flex">
          /
        </kbd>
      )}
      {value && (
        <button
          type="button"
          aria-label="Clear the search"
          className="pressable absolute inset-y-0 right-0 flex w-11 items-center justify-center text-ink-3"
          // The keyboard stays up if it was up, and down if it was down.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChange("")}
        >
          <span className="flex size-5 items-center justify-center rounded-full bg-ink-3 text-surface">
            <X size={13} strokeWidth={3} aria-hidden />
          </span>
        </button>
      )}
    </div>
  );
}
