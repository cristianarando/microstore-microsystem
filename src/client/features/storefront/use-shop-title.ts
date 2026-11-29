import { useEffect } from "react";
import { useApp } from "../../core/context";

export function useShopTitle(label?: string) {
  const { store } = useApp();
  const name = store?.name ?? "Microstore";
  useEffect(() => {
    if (!label) return;
    const previous = document.title;
    document.title = label + " · " + name;
    return () => {
      document.title = previous;
    };
  }, [label, name]);
}
