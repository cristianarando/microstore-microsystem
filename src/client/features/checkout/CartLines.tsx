import { Minus, Plus, Trash2 } from "lucide-react";
import { ProductArt } from "../../components";
import { money } from "../../core/format";
import { MAX_LINE_QUANTITY } from "../../../shared/cart-limits";
import { BagQuantity } from "./BagQuantity";
import type { CartItem } from "./cart";

export function CartLines({
  items,
  setItems,
  publicBag = false,
}: {
  items: CartItem[];
  setItems: (change: (items: CartItem[]) => CartItem[]) => void;
  publicBag?: boolean;
}) {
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
