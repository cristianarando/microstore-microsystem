import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { WifiOff } from "lucide-react";
import { api, setCommandActor } from "./core/api";
import { readableBrandColor } from "./core/brand-color";
import { AppContext, can, useApp } from "./core/context";
import { Loading } from "./components";
import { clearReceipts } from "./features/checkout/recent-confirmation";
import { AppRoutes } from "./routes";

export { AppContext, AppRoutes, can, useApp };

export function App() {
  const location = useLocation(),
    needsSession =
      location.pathname.startsWith("/admin") || location.pathname === "/pos";
  const [user, setUser] = useState<any>(null),
    [authChecked, setAuthChecked] = useState(false),
    [store, setStore] = useState<any>(null),
    [revision, setRevision] = useState(0),
    [online, setOnline] = useState(navigator.onLine);

  const updateUser = (next: any) => {
    if (!next) clearReceipts();
    setCommandActor(next?.id ?? null);
    if (next?.branch_ids?.length) {
      const storageKey = "microstore-branch:" + next.id;
      if (!next.branch_ids.includes(sessionStorage.getItem(storageKey)))
        sessionStorage.setItem(storageKey, next.branch_ids[0]);
    }
    setUser(next);
  };

  useEffect(() => {
    const expired = () => {
      updateUser(null);
      setAuthChecked(true);
    };
    window.addEventListener("microstore-auth-expired", expired);
    return () => window.removeEventListener("microstore-auth-expired", expired);
  }, []);

  useEffect(() => {
    if (store?.primary_color)
      document.documentElement.style.setProperty(
        "--brand-accent",
        readableBrandColor(store.primary_color),
      );
  }, [store]);

  useEffect(() => {
    api("/public/store")
      .then(setStore)
      .catch(() => {});
    const handler = () => setOnline(navigator.onLine);
    window.addEventListener("online", handler);
    window.addEventListener("offline", handler);
    navigator.serviceWorker?.register("/sw.js").catch(() => {});
    return () => {
      window.removeEventListener("online", handler);
      window.removeEventListener("offline", handler);
    };
  }, []);

  useEffect(() => {
    if (!needsSession || authChecked || user) return;
    let active = true;
    api("/auth/me")
      .then((next) => {
        if (active) updateUser(next);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, [needsSession, authChecked, user]);

  if (needsSession && !authChecked && !user) return <Loading />;

  return (
    <AppContext.Provider
      value={{
        user,
        setUser: updateUser,
        store,
        setStore,
        revision,
        refresh: () => setRevision((r) => r + 1),
      }}
    >
      {!online && (
        <div className="offline-banner">
          <WifiOff size={18} /> Sin conexión. Se requiere internet para vender,
          cobrar o actualizar inventario.
        </div>
      )}
      <AppRoutes />
    </AppContext.Provider>
  );
}

export default App;
