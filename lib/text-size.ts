/**
 * Text size on this device, as a share of the usual size. Everything is sized
 * in rem, so it scales the whole app. Two things go into it: what was picked
 * under Your account, and an iPhone's own setting, which web pages don't get
 * by themselves. (Chrome on Android applies the phone's setting on its own,
 * once the page asks for it: the text-scale tag in app/layout.tsx.) Both live
 * in cookies, so the server's first paint is already the right size.
 */
export const TEXT_SIZES = [
  { value: 1, label: "Standard" },
  { value: 1.15, label: "Large" },
  { value: 1.3, label: "Larger" },
] as const;

export const CHOSEN = "rt-text";
export const PHONE = "rt-phone-text";

/** iOS's body text at its standard size, in px. */
const IOS_STANDARD = 17;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const read = (v: string | undefined) => {
  const n = Number(v);
  return v && Number.isFinite(n) ? n : 1;
};

/** What was picked here: always one of the choices. */
export const chosenSize = (v: string | undefined): number => TEXT_SIZES.find((x) => x.value === read(v))?.value ?? 1;

/** An iPhone's setting as a share of the standard one. The largest accessibility sizes stop where the layout still holds. */
export const fromIos = (px: number): number => Math.round(clamp(px / IOS_STANDARD, 0.9, 1.6) * 100) / 100;

export const textScale = (chosen: string | undefined, phone: string | undefined): number => Math.round(clamp(chosenSize(chosen) * clamp(read(phone), 0.9, 1.6), 0.9, 2) * 100) / 100;
