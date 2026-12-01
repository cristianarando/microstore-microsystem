import { branchUrl } from "../../core/api";
import { useCallback, useEffect, useRef, useState } from "react";

export type LiveOrderNotice = {
  id: string;
  code: string;
  customer_name: string;
  total: number;
  delivery_type: "PICKUP" | "DELIVERY";
  created_at: string;
};

const AUTO_DISMISS_MS = 12_000;

/**
 * Subscribe an authenticated sales session to server-sent order updates and
 * refresh active queries whenever a new request or order transition arrives.
 */
export function useOrderEvents({
  enabled,
  onSync,
}: {
  enabled: boolean;
  onSync: () => void;
}) {
  const [liveOrder, setLiveOrder] = useState<LiveOrderNotice | null>(null);
  const onSyncRef = useRef(onSync);
  const hasConnectedRef = useRef(false);
  const dismissTimerRef = useRef<number | null>(null);

  onSyncRef.current = onSync;

  const clearDismissTimer = useCallback(() => {
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
  }, []);

  const dismissLiveOrder = useCallback(() => {
    clearDismissTimer();
    setLiveOrder(null);
  }, [clearDismissTimer]);

  useEffect(() => {
    if (!enabled || typeof EventSource === "undefined") {
      hasConnectedRef.current = false;
      dismissLiveOrder();
      return;
    }

    const source = new EventSource(branchUrl("/api/v1/admin/orders/events"));

    const onOpen = () => {
      if (hasConnectedRef.current) onSyncRef.current();
      else hasConnectedRef.current = true;
    };

    const onCreated = (event: MessageEvent<string>) => {
      onSyncRef.current();
      try {
        const payload = JSON.parse(event.data);
        if (!payload?.order?.code) return;
        setLiveOrder(payload.order);
        clearDismissTimer();
        dismissTimerRef.current = window.setTimeout(() => {
          setLiveOrder(null);
          dismissTimerRef.current = null;
        }, AUTO_DISMISS_MS);
      } catch {}
    };

    const onUpdated = () => {
      onSyncRef.current();
    };

    source.addEventListener("open", onOpen);
    source.addEventListener("order.created", onCreated as EventListener);
    source.addEventListener("order.updated", onUpdated);

    return () => {
      source.removeEventListener("open", onOpen);
      source.removeEventListener("order.created", onCreated as EventListener);
      source.removeEventListener("order.updated", onUpdated);
      source.close();
      clearDismissTimer();
    };
  }, [enabled, clearDismissTimer, dismissLiveOrder]);

  return { liveOrder, dismissLiveOrder };
}
