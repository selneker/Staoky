export const PRODUCT_KINDS = ['currency', 'subscription', 'pass', 'bundle', 'other'] as const;

export type ProductKind = (typeof PRODUCT_KINDS)[number];

/**
 * What a supplier product is, from the only fields the supplier gives us: its
 * name, and its description as a fallback. The narrow rules run first, so
 * "Weekly Membership" is a subscription and not the currency its name suggests,
 * and "Diamond Pack" stays currency rather than becoming a bundle.
 */
export const KIND_RULES: Array<{ kind: Exclude<ProductKind, 'other'>; pattern: RegExp }> = [
  { kind: 'subscription', pattern: /(subscription|membership|weekly|monthly|abonnement)/i },
  { kind: 'pass', pattern: /(pass)/i },
  { kind: 'currency', pattern: /(diamond|gem|coin|credit|point|crystal|robux|\buc\b|\bcp\b|\bvp\b|\bgc\b)/i },
  { kind: 'bundle', pattern: /(bundle|pack|special|limited|offer|chest|box)/i },
];

/** `other` is the documented home of everything we cannot name: never dropped. */
export function classifyKind(name: string, description?: string | null): ProductKind {
  // One haystack, rules in priority order: a description may carry the word the
  // name hides, and a name never matters less than the field next to it.
  const haystack = description ? `${name} ${description}` : name;
  for (const rule of KIND_RULES) {
    if (rule.pattern.test(haystack)) return rule.kind;
  }
  return 'other';
}
