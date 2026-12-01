import { MAX_CART_LINES, MAX_LINE_QUANTITY } from "../../../shared/cart-limits";

export type Offer = { id: string; available: number; price: number };
export type CartVariant = Offer & {
  name: string;
  attributes: string;
  sku: string;
  image_key: string | null;
};

export type CartItem = {
  variant_id: string;
  quantity: number;
  expected_price: number;
  name: string;
  attributes: string;
  available: number;
  image_key?: string | null;
  sku: string;
};

export function remainingQuantity(
  cart: CartItem[],
  p: Pick<CartVariant, "id" | "available">,
) {
  const existing = cart.find((item) => item.variant_id === p.id);
  if (!existing && cart.length >= MAX_CART_LINES) return 0;
  return Math.max(
    0,
    Math.min(p.available, MAX_LINE_QUANTITY) - (existing?.quantity ?? 0),
  );
}

export function addItem(cart: CartItem[], p: CartVariant, quantity = 1) {
  if (
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > remainingQuantity(cart, p)
  )
    return cart;
  const existing = cart.find((item) => item.variant_id === p.id);
  if (existing)
    return cart.map((i) =>
      i === existing
        ? { ...i, available: p.available, quantity: i.quantity + quantity }
        : i,
    );
  return [
    ...cart,
    {
      variant_id: p.id,
      quantity,
      expected_price: p.price,
      name: p.name,
      attributes: p.attributes,
      available: p.available,
      image_key: p.image_key,
      sku: p.sku,
    },
  ];
}

export function basket(cart: CartItem[]) {
  return cart.map(({ variant_id, quantity, expected_price }) => ({
    variant_id,
    quantity,
    expected_price,
  }));
}
