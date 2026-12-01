import type { ComponentProps } from "react";
import { CartLines } from "../checkout/CartLines";
import { useBagAvailability } from "./use-bag-availability";

export function PublicCartLines({
  items,
  setItems,
}: Pick<ComponentProps<typeof CartLines>, "items" | "setItems">) {
  useBagAvailability(
    items.length ? JSON.stringify(items.map((i) => i.variant_id)) : "",
    setItems,
  );
  return <CartLines items={items} setItems={setItems} publicBag />;
}
