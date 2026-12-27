import { useEffect, useState } from "react";

type Confirmation<T> = { value: T; expires: number };
const privacyKey = "microstore-shared-device";

export function clearReceipts() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("microstore-receipt:")) localStorage.removeItem(key);
    }
    sessionStorage.removeItem("microstore-last-receipt");
  } catch {
    // A browser may disable persistent storage.
  }
}

function sharedDevice() {
  try {
    return localStorage.getItem(privacyKey) === "1";
  } catch {
    return true;
  }
}

export function loadConfirmation<T>(key: string): Confirmation<T> | null {
  try {
    const record = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!record) return null;
    if (
      !sharedDevice() &&
      record.value &&
      Number.isFinite(record.expires) &&
      record.expires > Date.now()
    )
      return record;
    localStorage.removeItem(key);
  } catch {
    /* Browsers can deny persistent storage. */
  }
  return null;
}

// Only completed confirmations expire. Unacknowledged requests retain their
// original key and body in IndexedDB until reconciled with the server.
export function useRecentConfirmation<T>(key: string, hours: number) {
  const [entry, setEntry] = useState(() => ({
    key,
    record: loadConfirmation<T>(key),
  }));
  const [shared, setShared] = useState(sharedDevice);
  const current = entry.key === key ? entry.record : null;
  useEffect(() => {
    const sync = () => {
      setShared(sharedDevice());
      setEntry({ key, record: loadConfirmation<T>(key) });
    };
    const changed = (e: StorageEvent) => {
      if (!e.key || e.key === key || e.key === privacyKey) sync();
    };
    sync();
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [key]);
  useEffect(() => {
    if (!current) return;
    const expire = () => {
      if (current.expires <= Date.now())
        setEntry({ key, record: loadConfirmation<T>(key) });
    };
    const timer = setTimeout(
      expire,
      Math.max(0, current.expires - Date.now()) + 10,
    );
    window.addEventListener("pageshow", expire);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pageshow", expire);
    };
  }, [key, current]);
  function save(value: T | null) {
    const privateMode = shared || sharedDevice();
    const record =
      value === null
        ? null
        : {
            value,
            expires: Date.now() + (privateMode ? 5 * 60000 : hours * 3600000),
          };
    setEntry({ key, record });
    try {
      if (record && !privateMode)
        localStorage.setItem(key, JSON.stringify(record));
      else localStorage.removeItem(key);
    } catch {
      /* Keep the confirmed result on screen even without storage. */
    }
  }
  const control = (
    <label className="checkbox">
      <input
        type="checkbox"
        checked={shared}
        onChange={(e) => {
          const enabled = e.target.checked;
          setShared(enabled);
          setEntry({ key, record: null });
          try {
            localStorage.setItem(privacyKey, enabled ? "1" : "0");
            if (enabled) {
              clearReceipts();
              localStorage.removeItem("microstore-last-order");
            }
          } catch {
            setShared(true);
          }
        }}
      />
      Dispositivo compartido · no guardar confirmaciones
    </label>
  );
  return { value: current?.value ?? null, save, control };
}
