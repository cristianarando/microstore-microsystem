import { Minus, Plus, Trash2 } from "lucide-react";
import { ProductArt } from "../../components";
import { money } from "../../core/format";
import { MAX_CART_LINES, MAX_LINE_QUANTITY } from "../../../shared/cart-limits";
import type { Variant } from "./shop-types";
import { useBagAvailability } from "./use-bag-availability";
import { BagQuantity } from "./BagQuantity";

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
  p: Pick<Variant, "id" | "available">,
) {
  const existing = cart.find((item) => item.variant_id === p.id);
  if (!existing && cart.length >= MAX_CART_LINES) return 0;
  return Math.max(
    0,
    Math.min(p.available, MAX_LINE_QUANTITY) - (existing?.quantity ?? 0),
  );
}

export function addItem(cart: CartItem[], p: Variant, quantity = 1) {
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

export function CartLines({
  items,
  setItems,
  publicBag = false,
}: {
  items: CartItem[];
  setItems: (change: (items: CartItem[]) => CartItem[]) => void;
  publicBag?: boolean;
}) {
  useBagAvailability(
    publicBag && items.length
      ? JSON.stringify(items.map((i) => i.variant_id))
      : "",
    setItems,
  );
  return (
    <div className="cart-lines">
      {items.map((i) => (
        <div className="cart-line" key={i.variant_id}>
          <ProductArt product={i} small />
          <div className="cart-line-info">
            <strong>{i.name}</strong>
            <small>{i.attributes}</small>
            <span>{money(i.expected_price)}</span>
            <div className="quantity-stepper">
              <button
                aria-label={"Restar " + i.name}
                disabled={i.quantity <= 1}
                onClick={() =>
                  setItems((current) =>
                    current.map((row) =>
                      row.variant_id === i.variant_id && row.quantity > 1
                        ? { ...row, quantity: row.quantity - 1 }
                        : row,
                    ),
                  )
                }
              >
                <Minus size={13} />
              </button>
              <BagQuantity
                item={i}
                form={publicBag ? "public-checkout" : "pos-review"}
                change={(quantity) =>
                  setItems((current) =>
                    current.map((row) =>
                      row.variant_id === i.variant_id &&
                      quantity <= row.available
                        ? { ...row, quantity }
                        : row,
                    ),
                  )
                }
              />
              <button
                aria-label={"Sumar " + i.name}
                disabled={
                  i.quantity >= Math.min(i.available, MAX_LINE_QUANTITY)
                }
                onClick={() =>
                  setItems((current) =>
                    current.map((row) =>
                      row.variant_id === i.variant_id &&
                      row.quantity < Math.min(row.available, MAX_LINE_QUANTITY)
                        ? { ...row, quantity: row.quantity + 1 }
                        : row,
                    ),
                  )
                }
              >
                <Plus size={13} />
              </button>
            </div>
            {publicBag &&
              i.quantity >= Math.min(i.available, MAX_LINE_QUANTITY) && (
                <small>
                  {i.available < i.quantity
                    ? i.available === 0
                      ? "Esta variante está agotada."
                      : "Quedan " + i.available + " disponibles."
                    : "Máximo alcanzado"}
                </small>
              )}
          </div>
          <div className="cart-line-end">
            <button
              className="icon-button"
              aria-label={"Quitar " + i.name}
              onClick={() =>
                setItems((current) =>
                  current.filter((row) => row.variant_id !== i.variant_id),
                )
              }
            >
              <Trash2 size={15} />
            </button>
            <strong>{money(i.expected_price * i.quantity)}</strong>
          </div>
        </div>
      ))}
    </div>
  );
}
