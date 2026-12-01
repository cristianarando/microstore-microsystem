import { useCallback, useEffect, useRef, useState } from "react";
import type { CartItem } from "../checkout/cart";
import { readSavedCart } from "../checkout/saved-cart";

const storageKey = "microstore-cart";

function readBag(fallback: CartItem[] = []): CartItem[] {
  return readSavedCart(() => localStorage.getItem(storageKey), fallback);
}

export function useShoppingBag() {
  const [cart, setCart] = useState(() => readBag());
  const current = useRef(cart);
  const memoryOnly = useRef(false);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (
        event.storageArea !== localStorage ||
        (event.key !== storageKey && event.key !== null)
      )
        return;
      current.current = readBag(current.current);
      setCart(current.current);
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const update = useCallback((change: (items: CartItem[]) => CartItem[]) => {
    const previous = memoryOnly.current
      ? current.current
      : readBag(current.current);
    const next = change(previous);
    if (next !== previous) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
        memoryOnly.current = false;
      } catch {
        memoryOnly.current = true;
      }
    }
    current.current = next;
    setCart(next);
    return next !== previous;
  }, []);

  return { cart, update };
}
