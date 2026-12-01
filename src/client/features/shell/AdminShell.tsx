import { useData } from "../../core/hooks";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  Bell,
  ChevronDown,
  LogOut,
  Menu,
  Plus,
  Store,
  X,
} from "lucide-react";
import { can, useApp } from "../../core/context";
import { api, clientBranch } from "../../core/api";
import { labels, money } from "../../core/format";
import { LoginPage, staffHome } from "../auth";
import { adminNavItems, breadcrumbLabels } from "./navigation";
import { useOrderEvents } from "./use-order-events";

export function AdminShell() {
  const { user, setUser, store, refresh, revision } = useApp(),
    [mobile, setMobile] = useState(false),
    [logoFailed, setLogoFailed] = useState(false),
    location = useLocation(),
    navigate = useNavigate();
  const { liveOrder, dismissLiveOrder } = useOrderEvents({
    enabled: Boolean(user && can(user, "sales")),
    onSync: refresh,
  });
  const { data: branches } = useData<any[]>(
    user ? "/admin/branches" : null,
    revision,
  );
  useEffect(() => {
    const active = branches?.find((b) => b.active);
    if (!active || !user) return;
    const selected = branches?.find((b) => b.id === clientBranch());
    const historyKey = "microstore-history-branch:" + user.id;
    if (selected?.active || (selected && sessionStorage.getItem(historyKey) === selected.id)) return;
    sessionStorage.removeItem(historyKey);
    sessionStorage.setItem("microstore-branch:" + user.id, active.id);
    window.location.reload();
  }, [branches, user]);
  const menuButton = useRef<HTMLButtonElement>(null);
  const main = useRef<HTMLElement>(null);
  const lastLocation = useRef(location.key);

  useEffect(() => {
    setLogoFailed(false);
  }, [store?.logo_key]);

  useEffect(() => {
    if (lastLocation.current !== location.key && mobile) {
      setMobile(false);
      main.current?.focus({ preventScroll: true });
    }
    lastLocation.current = location.key;
  }, [location.key, mobile]);

  useEffect(() => {
    if (!mobile) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobile(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobile]);

  if (!user) return <LoginPage />;

  const workspaceItems = adminNavItems.filter(
    (item) => item.group === "workspace" && can(user, item.permission),
  );
  const managementItems = adminNavItems.filter(
    (item) => item.group === "management" && can(user, item.permission),
  );
  const currentTitle =
    breadcrumbLabels[location.pathname] ?? "Administración";
  const hasLogo = Boolean(store?.logo_key && !logoFailed);

  return (
    <div className="app-shell">
      <aside
        id="admin-sidebar"
        className={"sidebar " + (mobile ? "mobile-open" : "")}
      >
        <Link
          to={staffHome(user.role, store?.pos_enabled !== 0)}
          className="wordmark"
        >
          <span className="brand-symbol">m</span>microstore
          <span className="brand-dot">.</span>
        </Link>
        <div className="store-switch">
          <div className={"store-avatar" + (hasLogo ? " has-logo" : "")}>
            {hasLogo ? (
              <img
                alt=""
                src={"/api/v1/public/images/" + store.logo_key}
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <Store size={19} />
            )}
          </div>
          <div>
            <strong>{store?.name ?? "Mi comercio"}</strong>
            <small>Comercio · Bolivia</small>
          </div>
          <ChevronDown size={16} />
        </div>
        <div className="nav-caption">ESPACIO DE TRABAJO</div>
        <nav>
          {workspaceItems.map(({ path, label, icon: Icon }) => (
            <NavLink end={path === "/admin"} key={path} to={path}>
              <Icon size={19} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="nav-caption management-caption">ADMINISTRACIÓN</div>
        <nav>
          {managementItems.map(({ path, label, icon: Icon }) => (
            <NavLink key={path} to={path}>
              <Icon size={19} />
              {label}
            </NavLink>
          ))}
          {store?.catalog_enabled !== 0 && (
            <Link to="/" target="_blank">
              <Store size={19} />
              Ver mi tienda
              <ArrowUpRight size={15} className="nav-external" />
            </Link>
          )}
        </nav>
        <div className="sidebar-bottom">
          <span className="avatar">{user.name.slice(0, 2).toUpperCase()}</span>
          <div>
            <strong>{user.name}</strong>
            <small>{labels[user.role]}</small>
          </div>
          <button
            className="icon-button"
            aria-label="Cerrar sesión"
            onClick={async () => {
              await api("/auth/logout", { method: "POST", body: "{}" });
              setUser(null);
              navigate("/admin");
            }}
          >
            <LogOut size={17} />
          </button>
        </div>
        <div className="powered">
          una herramienta de <strong>blueshift ↗</strong>
        </div>
      </aside>
      {mobile && (
        <button
          className="menu-scrim"
          aria-label="Cerrar menú"
          onClick={() => {
            setMobile(false);
            menuButton.current?.focus();
          }}
        />
      )}
      <div className="workspace">
        <header className="topbar">
          <div>
            <button
              className="icon-button mobile-menu"
              ref={menuButton}
              aria-label="Abrir menú"
              aria-controls="admin-sidebar"
              aria-expanded={mobile}
              onClick={() => setMobile(!mobile)}
            >
              <Menu size={20} />
            </button>
            {branches?.length === 1 && store?.branches?.length > 1 && (
              <strong>{branches[0].name}</strong>
            )}
            {branches && branches.length > 1 && (
              <select
                aria-label="Sucursal activa"
                value={clientBranch() ?? branches[0].id}
                onChange={(e) => {
                  const historyKey = "microstore-history-branch:" + user.id;
                  if (branches.find((b) => b.id === e.target.value)?.active) sessionStorage.removeItem(historyKey);
                  else sessionStorage.setItem(historyKey, e.target.value);
                  sessionStorage.setItem(
                    "microstore-branch:" + user.id,
                    e.target.value,
                  );
                  window.location.reload();
                }}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.active ? "" : " (historial)"}
                  </option>
                ))}
              </select>
            )}
            <span className="breadcrumb">
              Mi comercio <span>/</span> <strong>{currentTitle}</strong>
            </span>
          </div>
          <div className="topbar-actions">
            <span className="online-indicator" data-online={navigator.onLine}>
              <i /> {navigator.onLine ? "Sistema en línea" : "Sin conexión"}
            </span>
            {store?.pos_enabled !== 0 &&
              can(user, "sales") &&
              location.pathname !== "/pos" && (
                <Link className="button compact" to="/pos">
                  <Plus size={16} /> Nueva venta
                </Link>
              )}
            <span className="avatar small">
              {user.name.slice(0, 2).toUpperCase()}
            </span>
          </div>
        </header>
        {liveOrder && (
          <aside
            className="live-order-alert"
            aria-live="polite"
            aria-label="Aviso de nuevo pedido"
          >
            <Bell size={16} aria-hidden="true" />
            <div className="live-order-copy">
              <strong>Nuevo pedido online · {liveOrder.code}</strong>
              <span>
                {liveOrder.customer_name} · {money(liveOrder.total)} ·{" "}
                {liveOrder.delivery_type === "DELIVERY"
                  ? "Delivery"
                  : "Retiro en tienda"}
              </span>
            </div>
            {location.pathname !== "/admin/pedidos" && (
              <Link
                className="button secondary compact"
                to="/admin/pedidos"
                onClick={dismissLiveOrder}
              >
                Ver pedidos
              </Link>
            )}
            <button
              type="button"
              className="icon-button"
              aria-label="Descartar aviso"
              onClick={dismissLiveOrder}
            >
              <X size={16} />
            </button>
          </aside>
        )}
        <main
          ref={main}
          tabIndex={-1}
          className={"main " + (location.pathname === "/pos" ? "pos-main" : "")}
        >
          <Outlet />
        </main>
        <footer className="workspace-footer">
          <span>Microstore by Blueshift</span>
          <span>BOB · Hora de Bolivia (GMT−4)</span>
        </footer>
      </div>
    </div>
  );
}
