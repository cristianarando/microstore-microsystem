import { money } from "../../core/format";
import type { CartItem } from "../storefront/CartLines";

export type RegisterReview = {
  session_id: string;
  offers: { id: string; price: number; available: number }[];
  methods: {
    payment_cash: number;
    payment_qr: number;
    payment_transfer: number;
  };
};

export function reconcileSale(
  items: CartItem[],
  offers: RegisterReview["offers"],
) {
  const changes: string[] = [];
  const byId = new Map(offers.map((offer) => [offer.id, offer]));
  const cart = items.flatMap((line) => {
    const offer = byId.get(line.variant_id);
    const label = line.name + " · " + line.attributes;
    if (!offer || offer.available <= 0) {
      changes.push(label + " ya no está disponible y se quitó de la venta.");
      return [];
    }
    const quantity = Math.min(line.quantity, offer.available);
    if (quantity !== line.quantity)
      changes.push(
        label +
          ": la cantidad pasó de " +
          line.quantity +
          " a " +
          quantity +
          ".",
      );
    if (line.expected_price !== offer.price)
      changes.push(
        label +
          ": el precio pasó de " +
          money(line.expected_price) +
          " a " +
          money(offer.price) +
          ".",
      );
    return [
      {
        ...line,
        quantity,
        expected_price: offer.price,
        available: offer.available,
      },
    ];
  });
  return { cart, changes };
}
