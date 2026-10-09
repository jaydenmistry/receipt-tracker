/**
 * The household category preset, seeded once on first boot. Admins can rename,
 * recolour, add, archive and merge afterwards. Icons are lucide-react names.
 */

export interface PresetCategory {
  name: string;
  slug: string;
  icon: string;
  color: string;
  taxType?: string;
  children?: { name: string; slug: string; icon?: string; taxType?: string }[];
}

export const CATEGORY_PRESET: PresetCategory[] = [
  {
    name: "Groceries",
    slug: "groceries",
    icon: "shopping-cart",
    color: "#16a34a",
    children: [
      { name: "Warehouse club", slug: "groceries-warehouse" },
      { name: "Alcohol", slug: "groceries-alcohol" },
    ],
  },
  {
    name: "Dining out",
    slug: "dining",
    icon: "utensils",
    color: "#ea580c",
    children: [
      { name: "Restaurants", slug: "dining-restaurants" },
      { name: "Fast food", slug: "dining-fast-food" },
      { name: "Coffee & treats", slug: "dining-coffee" },
      { name: "Delivery", slug: "dining-delivery" },
    ],
  },
  {
    name: "Gas & fuel",
    slug: "gas",
    icon: "fuel",
    color: "#0f766e",
  },
  {
    name: "Auto",
    slug: "auto",
    icon: "car",
    color: "#9333ea",
    children: [
      { name: "Maintenance & repair", slug: "auto-maintenance" },
      { name: "Parking & tolls", slug: "auto-parking" },
      { name: "Car wash", slug: "auto-wash" },
      { name: "Registration & fees", slug: "auto-fees" },
    ],
  },
  {
    name: "Utilities",
    slug: "utilities",
    icon: "plug",
    color: "#0891b2",
    children: [
      { name: "Electric & gas", slug: "utilities-energy" },
      { name: "Water & trash", slug: "utilities-water" },
      { name: "Internet & phone", slug: "utilities-internet" },
    ],
  },
  {
    name: "Home",
    slug: "home",
    icon: "house",
    color: "#a16207",
    children: [
      { name: "Home improvement", slug: "home-improvement" },
      { name: "Furniture & decor", slug: "home-furniture" },
      { name: "Garden & outdoor", slug: "home-garden" },
      { name: "Appliances", slug: "home-appliances" },
    ],
  },
  {
    name: "Household supplies",
    slug: "household",
    icon: "spray-can",
    color: "#65a30d",
  },
  {
    name: "Medical",
    slug: "medical",
    icon: "stethoscope",
    color: "#059669",
    taxType: "medical",
    children: [
      { name: "Pharmacy", slug: "medical-pharmacy", taxType: "medical" },
      { name: "Doctor & hospital", slug: "medical-doctor", taxType: "medical" },
      { name: "Dental", slug: "medical-dental", taxType: "medical" },
      { name: "Vision", slug: "medical-vision", taxType: "medical" },
    ],
  },
  {
    name: "Personal care",
    slug: "personal-care",
    icon: "sparkles",
    color: "#db2777",
    children: [{ name: "Hair & beauty", slug: "personal-care-beauty" }],
  },
  {
    name: "Clothing",
    slug: "clothing",
    icon: "shirt",
    color: "#7c3aed",
    children: [{ name: "Shoes", slug: "clothing-shoes" }],
  },
  {
    name: "Kids",
    slug: "kids",
    icon: "baby",
    color: "#f59e0b",
    children: [
      { name: "School & supplies", slug: "kids-school" },
      { name: "Childcare", slug: "kids-childcare", taxType: "childcare" },
      { name: "Toys & activities", slug: "kids-activities" },
    ],
  },
  {
    name: "Pets",
    slug: "pets",
    icon: "paw-print",
    color: "#8b5e3c",
    children: [
      { name: "Pet food & supplies", slug: "pets-supplies" },
      { name: "Vet", slug: "pets-vet" },
    ],
  },
  {
    name: "Entertainment",
    slug: "entertainment",
    icon: "ticket",
    color: "#c026d3",
    children: [
      { name: "Movies & events", slug: "entertainment-events" },
      { name: "Hobbies & games", slug: "entertainment-hobbies" },
      { name: "Books & media", slug: "entertainment-books" },
    ],
  },
  {
    name: "Subscriptions",
    slug: "subscriptions",
    icon: "repeat",
    color: "#4f46e5",
  },
  {
    name: "Travel",
    slug: "travel",
    icon: "plane",
    color: "#0284c7",
    children: [
      { name: "Lodging", slug: "travel-lodging" },
      { name: "Flights", slug: "travel-flights" },
      { name: "Transit & rideshare", slug: "travel-transit" },
    ],
  },
  {
    name: "Electronics",
    slug: "electronics",
    icon: "laptop",
    color: "#475569",
  },
  {
    name: "Gifts",
    slug: "gifts",
    icon: "gift",
    color: "#be185d",
  },
  {
    name: "Charity & donations",
    slug: "charity",
    icon: "heart-handshake",
    color: "#7e22ce",
    taxType: "charitable",
  },
  {
    name: "Education",
    slug: "education",
    icon: "graduation-cap",
    color: "#0369a1",
    taxType: "education",
  },
  {
    name: "Business",
    slug: "business",
    icon: "briefcase",
    color: "#334155",
    taxType: "business",
    children: [{ name: "Home office", slug: "business-home-office", taxType: "home_office" }],
  },
  {
    name: "Fees & services",
    slug: "fees",
    icon: "receipt-text",
    color: "#64748b",
    children: [
      { name: "Bank & card fees", slug: "fees-bank" },
      { name: "Shipping & postage", slug: "fees-shipping" },
    ],
  },
  {
    name: "Other",
    slug: "other",
    icon: "circle-ellipsis",
    color: "#94a3b8",
  },
];
