/** Tax treatments a receipt or line item can carry. Informational, not tax advice. */
export const TAX_TYPES = {
  medical: { label: "Medical", hint: "Medical & dental expenses (Schedule A, above 7.5% of AGI); HSA/FSA eligible" },
  charitable: { label: "Charitable", hint: "Donations to qualified organizations (Schedule A)" },
  business: { label: "Business", hint: "Ordinary and necessary business expenses (Schedule C)" },
  home_office: { label: "Home office", hint: "Supplies and costs for a home office used for business" },
  education: { label: "Education", hint: "Tuition, books and supplies (education credits, 529)" },
  childcare: { label: "Childcare", hint: "Dependent care (credit or dependent-care FSA)" },
} as const;

export type TaxType = keyof typeof TAX_TYPES;

export function isTaxType(v: unknown): v is TaxType {
  return typeof v === "string" && v in TAX_TYPES;
}

export function taxLabel(v: string | null | undefined): string | null {
  return v && isTaxType(v) ? TAX_TYPES[v].label : null;
}
