import type { CartItem } from "./CartLines";

export function readSavedCart(
  read: () => string | null,
  fallback: CartItem[] = [],
): CartItem[] {
  try {
    const saved: unknown = JSON.parse(read() ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter(
      (item) =>
        item &&
        typeof item.variant_id === "string" &&
        typeof item.name === "string" &&
        Number.isSafeInteger(item.quantity) &&
        item.quantity > 0 &&
        Number.isSafeInteger(item.expected_price) &&
        item.expected_price >= 0 &&
        Number.isSafeInteger(item.available) &&
        item.available >= 0,
    );
  } catch {
    return fallback;
  }
}
