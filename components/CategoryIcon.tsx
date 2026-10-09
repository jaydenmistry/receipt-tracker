import {
  Baby,
  Briefcase,
  Car,
  CircleEllipsis,
  Fuel,
  Gift,
  GraduationCap,
  HeartHandshake,
  House,
  Laptop,
  type LucideIcon,
  PawPrint,
  Plane,
  Plug,
  ReceiptText,
  Repeat,
  Shirt,
  ShoppingCart,
  Sparkles,
  SprayCan,
  Stethoscope,
  Tag,
  Ticket,
  Utensils,
} from "lucide-react";
import { categoryInk } from "@/lib/category-style";

/** Only the icons categories can use, so the bundle doesn't carry all of lucide. */
export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  baby: Baby,
  briefcase: Briefcase,
  car: Car,
  "circle-ellipsis": CircleEllipsis,
  fuel: Fuel,
  gift: Gift,
  "graduation-cap": GraduationCap,
  "heart-handshake": HeartHandshake,
  house: House,
  laptop: Laptop,
  "paw-print": PawPrint,
  plane: Plane,
  plug: Plug,
  "receipt-text": ReceiptText,
  repeat: Repeat,
  shirt: Shirt,
  "shopping-cart": ShoppingCart,
  sparkles: Sparkles,
  "spray-can": SprayCan,
  stethoscope: Stethoscope,
  tag: Tag,
  ticket: Ticket,
  utensils: Utensils,
};

export function CategoryIcon({ icon, color, size = "md" }: { icon: string | null | undefined; color: string | null | undefined; size?: "sm" | "md" | "lg" }) {
  const Icon = (icon && CATEGORY_ICONS[icon]) || Tag;
  const box = size === "sm" ? "size-7 rounded-lg" : size === "lg" ? "size-11 rounded-2xl" : "size-9 rounded-xl";
  const glyph = size === "sm" ? 14 : size === "lg" ? 20 : 17;
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${box}`}
      style={{ backgroundColor: `color-mix(in srgb, ${color ?? "#64748b"} 14%, transparent)`, color: categoryInk(color) }}
      aria-hidden
    >
      <Icon size={glyph} strokeWidth={2} />
    </span>
  );
}
