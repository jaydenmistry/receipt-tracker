/** "/" goes to the search field, wherever someone is. If it's on another page, that page puts the cursor there when it opens. */
let wanted = false;

export const wantSearch = (): void => void (wanted = true);

export function takeSearch(): boolean {
  const was = wanted;
  wanted = false;
  return was;
}

/** The search field that's on screen now. */
export const searchField = (): HTMLInputElement | null => [...document.querySelectorAll<HTMLInputElement>("input[type=search]")].find((x) => x.offsetParent !== null && !x.closest("dialog")) ?? null;
