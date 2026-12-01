import { useEffect } from "react";
import { api } from "../../core/api";
import type { CartItem } from "../checkout/cart";
import type { Offer } from "./shop-types";

export function useBagAvailability(
  ids: string,
  update: (change: (items: CartItem[]) => CartItem[]) => void,
) {
  useEffect(() => {
    if (!ids) return;
    const variants: string[] = JSON.parse(ids);
    const controller = new AbortController();
    let fetching = false;
    async function refresh() {
      if (fetching || document.visibilityState === "hidden") return;
      fetching = true;
      try {
        const offers = await api<Offer[]>("/public/availability", {
          method: "POST",
          body: ids,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const available = new Map(variants.map((id) => [id, 0]));
        for (const offer of offers) available.set(offer.id, offer.available);
        update((items) => {
          if (
            !items.some(
              (item) =>
                available.has(item.variant_id) &&
                available.get(item.variant_id) !== item.available,
            )
          )
            return items;
          return items.map((item) => ({
            ...item,
            available: available.get(item.variant_id) ?? item.available,
          }));
        });
      } catch {
        // The quote shows connection errors and blocks checkout until it succeeds.
      } finally {
        fetching = false;
      }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [ids, update]);
}
