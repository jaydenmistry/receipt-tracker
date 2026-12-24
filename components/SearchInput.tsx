"use client";

import { Search, X } from "lucide-react";

/** A search field with an X that empties it in one tap. `onClear`: when emptying it does more than change what's typed. */
export function SearchInput({ value, onChange, onClear, label, placeholder = label, className = "" }: { value: string; onChange: (v: string) => void; onClear?: () => void; label: string; placeholder?: string; className?: string }) {
  return (
    <div className={`relative ${className}`}>
      <Search size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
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
      {value && (
        <button
          type="button"
          aria-label="Clear the search"
          className="pressable absolute inset-y-0 right-0 flex w-11 items-center justify-center text-ink-3"
          // The keyboard stays up if it was up, and down if it was down.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onChange("");
            onClear?.();
          }}
        >
          <span className="flex size-5 items-center justify-center rounded-full bg-ink-3 text-surface">
            <X size={13} strokeWidth={3} aria-hidden />
          </span>
        </button>
      )}
    </div>
  );
}
