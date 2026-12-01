import { useEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  CircleMinus,
  Clock,
  Grid2X2,
  MapPin,
  Menu,
  Search,
  ShoppingBag,
  Store,
} from "lucide-react";
import { catalogUrl, initialFilters, readFilters } from "../../../shared/catalog";
import { useApp } from "../../core/context";
import type { Category } from "./shop-types";

export function StockBadge({ available }: { available: number }) {
  const inStock = available > 0;
  const Icon = inStock ? Check : CircleMinus;
  return (
    <span className={"stock-badge " + (inStock ? "stock-yes" : "stock-no")}>
      <Icon size={15} aria-hidden="true" />
      {inStock ? "Disponible" : "Agotado"}
    </span>
  );
}

export function ShopHeader({
  categories,
  quantity,
}: {
  categories: Category[];
  quantity: number;
}) {
  const { store } = useApp();
  const location = useLocation(),
    navigate = useNavigate();
  const activeQuery = readFilters(new URLSearchParams(location.search)).q;
  const [draft, setDraft] = useState(activeQuery);
  useEffect(() => {
    setDraft(activeQuery);
  }, [activeQuery, location.pathname]);
  useEffect(() => {
    if (location.pathname === "/catalogo" && location.hash === "#buscar")
      document.getElementById("market-search-input")?.focus();
  }, [location.pathname, location.hash]);
  return (
    <header className="market-header">
      {(store?.address || store?.hours) && (
        <div className="market-utility">
          <div className="market-wrap">
            {store?.address && (
              <Link to="/contacto">
                <MapPin size={14} /> {store.address}
              </Link>
            )}
            {store?.hours && (
              <span>
                <Clock size={14} /> {store.hours}
              </span>
            )}
          </div>
        </div>
      )}
      <div className="market-wrap market-mast">
        <Link
          to="/"
          className="market-brand"
          aria-label={"Inicio de " + (store?.name ?? "la tienda")}
        >
          {store?.logo_key ? (
            <img alt="" src={"/api/v1/public/images/" + store.logo_key} />
          ) : (
            <span className="brand-mark">
              <Store size={24} />
            </span>
          )}
          <strong>{store?.name ?? "Mi tienda"}</strong>
        </Link>
        <form
          role="search"
          className="market-search"
          onSubmit={(e) => {
            e.preventDefault();
            navigate(catalogUrl({ ...initialFilters, q: draft.trim() }));
          }}
        >
          <input
            id="market-search-input"
            type="search"
            aria-label="Buscar productos en toda la tienda"
            placeholder="¿Qué estás buscando?"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={100}
          />
          <button type="submit" aria-label="Buscar productos">
            <Search size={20} />
            <span>Buscar</span>
          </button>
        </form>
        {store?.orders_enabled !== 0 && (
          <Link
            className="market-bag"
            to="/carrito"
            aria-label={`Mi bolsa, ${quantity} ${quantity === 1 ? "artículo" : "artículos"}`}
          >
            <ShoppingBag size={21} />
            <span>Mi bolsa</span>
            <b>{quantity}</b>
          </Link>
        )}
      </div>
      <nav aria-label="Navegación de la tienda" className="market-nav">
        <div className="market-wrap">
          <NavLink className="department-link" to="/categorias">
            <Menu size={17} /> Categorías
          </NavLink>
          <NavLink to="/catalogo">Catálogo</NavLink>
          {categories.slice(0, 4).map((c) => (
            <NavLink
              className="nav-category"
              key={c.id}
              end
              to={catalogUrl({ ...initialFilters, category: c.id })}
            >
              {c.name}
            </NavLink>
          ))}
          <NavLink className="help-link" to="/como-comprar">
            Cómo comprar
          </NavLink>
        </div>
      </nav>
    </header>
  );
}

export function Crumbs({
  current,
  parent,
}: {
  current: string;
  parent?: { label: string; to: string };
}) {
  return (
    <nav className="market-crumbs" aria-label="Ruta de navegación">
      <Link to="/">Inicio</Link>
      <ChevronRight />
      {parent && (
        <>
          <Link to={parent.to}>{parent.label}</Link>
          <ChevronRight />
        </>
      )}
      <span aria-current="page">{current}</span>
    </nav>
  );
}

export function ShopFooter() {
  const { store } = useApp();
  return (
    <footer className="market-footer">
      <div className="market-wrap">
        <strong>{store?.name ?? "Mi tienda"}</strong>
        <nav aria-label="Información de la tienda">
          <Link to="/como-comprar">Cómo comprar</Link>
          <Link to="/contacto">Contacto</Link>
          <Link to="/terminos">Términos</Link>
          <Link to="/privacidad">Privacidad</Link>
          <Link to="/admin">Mi administración</Link>
        </nav>
        <small>Bolivia · Precios en Bs</small>
      </div>
    </footer>
  );
}

export function CategoryDirectory({ categories }: { categories: Category[] }) {
  return (
    <div className="category-directory">
      {categories.map((c) => (
        <Link
          className="department-card"
          to={catalogUrl({ ...initialFilters, category: c.id })}
          key={c.id}
        >
          <div className="department-art">
            {c.image_key ? (
              <img
                loading="lazy"
                src={"/api/v1/public/images/" + c.image_key}
                alt=""
              />
            ) : (
              <Grid2X2 size={28} />
            )}
          </div>
          <span>
            <strong>{c.name}</strong>
            <small>
              {c.count} {c.count === 1 ? "producto" : "productos"}
            </small>
          </span>
          <ArrowRight size={18} />
        </Link>
      ))}
    </div>
  );
}

export function BackToCatalog({
  to = "/catalogo",
  label = "Volver al catálogo",
}: {
  to?: string;
  label?: string;
}) {
  return (
    <Link to={to} className="market-back">
      <ArrowLeft size={16} />
      {label}
    </Link>
  );
}
