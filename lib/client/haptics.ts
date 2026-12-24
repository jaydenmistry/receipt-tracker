/**
 * Small buzzes for things that just happened. They work on Android; Safari
 * gives websites no way to do it, except that its own switch taps by itself
 * when it's flipped (components/Grouped.tsx).
 */
const BUZZ = {
  /** Something flipped, got picked up, or will happen on letting go. */
  tick: 10,
  /** Saved, filed, found. */
  done: [20, 60, 30],
  /** It didn't work, or needs another look. */
  wrong: [40, 70, 40],
} as const;

export function buzz(kind: keyof typeof BUZZ): void {
  // Ignored by the browser until the first tap on the page.
  navigator.vibrate?.(BUZZ[kind] as number | number[]);
}
