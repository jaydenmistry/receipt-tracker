/** Light, dark, or follow the device. Saved per person; the server puts it on <html data-theme>. */
export const APPEARANCES = ["system", "light", "dark"] as const;
export type Appearance = (typeof APPEARANCES)[number];

export function asAppearance(v: unknown): Appearance {
  return v === "light" || v === "dark" ? v : "system";
}

/** Browser chrome colour (status bar, tab strip) for each theme: the page background. */
export const THEME_COLOR = { light: "#f6f7f8", dark: "#0b0d10" } as const;
