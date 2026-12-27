import { useEffect, useRef, useState } from "react";
import {
  api,
  isDefinitiveRejection,
  previousCheckoutKey,
} from "../../core/api";

type Attempt<T> = { id: string; body: T; startedAt?: string };
const table = "pending";

// Read and conditionally replace one record in a single transaction, even across tabs.
async function change<T>(
  scope: string,
  update: (saved: Attempt<T> | null) => Attempt<T> | null,
) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("microstore-checkouts", 1);
    open.onupgradeneeded = () => open.result.createObjectStore(table);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<Attempt<T> | null>((resolve, reject) => {
      const tx = db.transaction(table, "readwrite", { durability: "strict" });
      const store = tx.objectStore(table);
      const read = store.get(scope);
      let next: Attempt<T> | null;
      let failure: unknown;
      read.onsuccess = () => {
        try {
          const saved = read.result ?? null;
          next = update(saved);
          if (next !== saved) {
            if (next) store.put(next, scope);
            else store.delete(scope);
          }
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(next);
      tx.onabort = () =>
        reject(
          failure ??
            tx.error ??
            new Error("No se pudo guardar la operación en este navegador."),
        );
    });
  } finally {
    db.close();
  }
}

async function restore<T>(scope: string, path: string) {
  const legacy = sessionStorage.getItem(scope);
  if (!legacy) return change<T>(scope, (saved) => saved);
  const body: T = JSON.parse(legacy);
  const id = (await previousCheckoutKey(path, body)) ?? crypto.randomUUID();
  const saved = await change<T>(scope, (current) => current ?? { id, body });
  if (saved?.id === id) sessionStorage.removeItem(scope);
  return saved;
}

export function useCheckoutRecovery<T>(
  scope: string,
  path: string,
  actor?: string,
) {
  const [pending, setPending] = useState<Attempt<T> | null>(null);
  const [error, setError] = useState("");
  const [lookup, setLookup] = useState<{
    id: string;
    recorded: boolean;
    code?: string;
  } | null>(null);
  useEffect(() => {
    if (!pending || !actor || path !== "/pos/checkout") return;
    const controller = new AbortController();
    const check = () => {
      void api<{ recorded: boolean; code?: string }>(path + "/status", {
        method: "POST",
        body: JSON.stringify(pending.body),
        headers: { "Idempotency-Key": pending.id, "X-Checkout-Actor": actor },
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(10000),
        ]),
      })
        .then((result) => {
          if (!controller.signal.aborted)
            setLookup({ id: pending.id, ...result });
        })
        .catch(() => {
          // A failed status probe never changes the retained checkout.
          if (!controller.signal.aborted) setLookup(null);
        });
    };
    check();
    window.addEventListener("online", check);
    return () => {
      controller.abort();
      window.removeEventListener("online", check);
    };
  }, [pending, actor, path]);
  const notifier = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    let active = true;
    const channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel(scope)
        : null;
    notifier.current = channel;
    const reload = () =>
      restore<T>(scope, path)
        .then((saved) => {
          if (active) setPending(saved);
        })
        .catch(() => {
          if (active)
            setError(
              "No se pudo leer la operación pendiente. Revisa el almacenamiento de este navegador.",
            );
        });
    void reload();
    if (channel) channel.onmessage = reload;
    return () => {
      active = false;
      notifier.current = null;
      channel?.close();
    };
  }, [scope, path]);

  function notify() {
    notifier.current?.postMessage("changed");
  }

  async function submit<R>(
    body: T,
    complete: (result: R, original: T) => void,
  ) {
    // A retry carries its original ID. A stale recovery screen cannot create a new sale.
    if (sessionStorage.getItem(scope)) await restore<T>(scope, path);
    const id = pending?.id ?? crypto.randomUUID();
    const attempt = await change<T>(
      scope,
      (saved) =>
        saved ??
        (pending ? null : { id, body, startedAt: new Date().toISOString() }),
    );
    if (!attempt || attempt.id !== id) {
      setPending(attempt);
      throw new Error(
        "La operación cambió en otra pestaña. Revisa el resultado antes de continuar.",
      );
    }
    notify();
    try {
      const result = await api<R>(path, {
        method: "POST",
        body: JSON.stringify(attempt.body),
        signal: AbortSignal.timeout(30000),
        headers: {
          "Idempotency-Key": attempt.id,
          ...(actor ? { "X-Checkout-Actor": actor } : {}),
        },
      });
      const next = await change<T>(scope, (saved) => {
        if (saved?.id !== id) return saved;
        complete(result, attempt.body);
        return null;
      });
      setPending(next);
      notify();
    } catch (e) {
      if (isDefinitiveRejection(e)) {
        setPending(
          await change<T>(scope, (saved) => (saved?.id === id ? null : saved)),
        );
      } else {
        setPending(await change<T>(scope, (saved) => saved));
      }
      notify();
      throw e;
    }
  }
  return {
    pending: pending?.body ?? null,
    pendingSince: pending?.startedAt,
    lookup: pending && lookup?.id === pending.id ? lookup : null,
    submit,
    error,
  };
}
