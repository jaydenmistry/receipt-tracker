/**
 * Learned categorization rules. Deterministic and applied AFTER Claude, so a
 * rule the family set always wins over the model's guess.
 */

export interface Rule {
  id: string;
  matchType: "merchant" | "item";
  pattern: string; // merchant key, or lowercased keyword
  categoryId: string;
  taxType: string | null;
}

export interface RuleTarget {
  merchantKey: string | null;
  categoryId: string | null;
  taxType: string | null;
  items: { description: string; name: string | null; categoryId: string | null; taxType: string | null }[];
}

export interface RuleOutcome {
  /** Rule ids that matched, for hit counting. */
  applied: string[];
}

export function applyRules(target: RuleTarget, rules: Rule[]): RuleOutcome {
  const applied = new Set<string>();

  const merchantRule = target.merchantKey ? rules.find((r) => r.matchType === "merchant" && r.pattern === target.merchantKey) : undefined;
  if (merchantRule) {
    target.categoryId = merchantRule.categoryId;
    if (merchantRule.taxType) target.taxType = merchantRule.taxType;
    applied.add(merchantRule.id);
  }

  // Longest keyword wins ("printer ink" beats "ink").
  const itemRules = rules.filter((r) => r.matchType === "item").sort((a, b) => b.pattern.length - a.pattern.length);
  for (const item of target.items) {
    const hay = `${item.description} ${item.name ?? ""}`.toLowerCase();
    const rule = itemRules.find((r) => hay.includes(r.pattern));
    if (rule) {
      item.categoryId = rule.categoryId;
      if (rule.taxType) item.taxType = rule.taxType;
      applied.add(rule.id);
    } else if (merchantRule && !item.categoryId) {
      item.categoryId = merchantRule.categoryId;
    }
  }
  return { applied: [...applied] };
}

/** A keyword worth remembering from an item description: drop sizes, counts and codes. */
export function itemKeyword(description: string): string {
  return description
    .toLowerCase()
    .replace(/\b\d+(\.\d+)?\s*(oz|lb|lbs|ct|pk|pack|ml|l|g|kg|mg|gal|in|ft)\b/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 3)
    .join(" ")
    .trim();
}
