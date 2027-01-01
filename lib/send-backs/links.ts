import { sameStore } from "./logic";

/** Where to look up a return, and who to ask about it. On a phone these open the store's own app. */
export function linksFor(store: string | null): { orders: string; contact: string } | null {
  return store && sameStore(store, "Amazon") ? { orders: "https://www.amazon.com/gp/css/order-history", contact: "https://www.amazon.com/gp/help/customer/contact-us" } : null;
}
