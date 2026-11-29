import type { Database } from "../../runtime/contracts";

export type StoreEvent =
  | {
      type: "order.created";
      order: {
        id: string;
        code: string;
        customer_name: string;
        total: number;
        delivery_type: "PICKUP" | "DELIVERY";
        created_at: string;
      };
    }
  | {
      type: "order.updated";
      orderId: string;
      status: string;
    };

type Subscriber = {
  send: (event: StoreEvent) => void;
  close: () => void;
};

const channels = new WeakMap<Database, Set<Subscriber>>();

/** Subscribe a live SSE stream to events emitted for a single store database. */
export function subscribeStoreEvents(
  db: Database,
  subscriber: Subscriber,
): () => void {
  let set = channels.get(db);
  if (!set) {
    set = new Set();
    channels.set(db, set);
  }
  set.add(subscriber);
  return () => {
    set?.delete(subscriber);
  };
}

/** Broadcast an order event to all active subscribers for the store database. */
export function publishStoreEvent(db: Database, event: StoreEvent): void {
  const set = channels.get(db);
  if (!set) return;
  for (const subscriber of [...set]) {
    try {
      subscriber.send(event);
    } catch {
      set.delete(subscriber);
    }
  }
}

/** Close all open event streams for a database before shutdown or restore. */
export function closeStoreEvents(db: Database): void {
  const set = channels.get(db);
  if (!set) return;
  channels.delete(db);
  for (const subscriber of [...set]) {
    try {
      subscriber.close();
    } catch {}
  }
}
