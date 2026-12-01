import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ArrowRight, CheckCircle2, X } from "lucide-react";
import { useApp } from "../../core/context";
import { useData } from "../../core/hooks";
import { Empty, ErrorBox, Form } from "../../components";
import { useShopTitle } from "./use-shop-title";
import { PublicCartLines } from "./PublicCartLines";
import { addItem } from "../checkout/cart";
import { useShoppingBag } from "./use-shopping-bag";
import { CheckoutForm } from "./CheckoutForm";
import { useOrderSubmission } from "./use-order-submission";
import { Crumbs, ShopFooter, ShopHeader } from "./ShopFrame";
import { DepartmentsPage, HomePage, ShoppingHelpPage } from "./ShopPages";
import { CatalogPage } from "./CatalogPage";
import { ProductPage } from "./ProductPage";
import type { Category, OrderResult } from "./shop-types";

function readLocal<T>(key: string, defaultValue: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? defaultValue;
  } catch {
    return defaultValue;
  }
}

function NotFoundPage() {
  useShopTitle("Página no encontrada");
  return (
    <main className="market-wrap market-page">
      <h1>Página no encontrada</h1>
      <Link className="market-back" to="/catalogo">
        Volver al catálogo
      </Link>
    </main>
  );
}

function OrderConfirmation({
  result,
  onHide,
}: {
  result: OrderResult;
  onHide: () => void;
}) {
  const [notice, setNotice] = useState("");
  return (
    <section className="last-order" aria-label="Última solicitud">
      <CheckCircle2 size={21} />
      <div>
        <strong>Tu solicitud {result.code} está registrada.</strong>
        <span>
          Consulta el seguimiento para saber si la tienda ya reservó tus
          productos.
        </span>
      </div>
      <a
        href={result.whatsapp_url}
        target="_blank"
        rel="noreferrer"
        className="market-primary"
      >
        Abrir WhatsApp
      </a>
      <button
        className="text-button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(result.message);
            setNotice("Mensaje copiado.");
          } catch {
            setNotice(
              "No se pudo copiar. Usa Abrir WhatsApp para ver el mensaje.",
            );
          }
        }}
      >
        Copiar mensaje
      </button>
      {notice && <span role="status">{notice}</span>}
      <a href={result.tracking_url}>
        Seguimiento <ArrowRight size={14} />
      </a>
      <button
        aria-label="Ocultar solicitud"
        className="icon-button"
        onClick={onHide}
      >
        <X size={17} />
      </button>
    </section>
  );
}

export function StorefrontShell({ children }: { children?: ReactNode }) {
  const { store } = useApp(),
    location = useLocation();
  const { data, loading, error } = useData<Category[]>("/public/categories");
  const pageLabels: Record<string, string> = {
    "/": "Inicio",
    "/como-comprar": "Cómo comprar",
    "/contacto": "Contacto",
    "/carrito": "Mi bolsa",
    "/categorias": "Categorías",
    "/terminos": "Condiciones de compra",
    "/privacidad": "Privacidad",
  };
  useShopTitle(
    location.pathname.startsWith("/pedido/")
      ? "Seguimiento del pedido"
      : pageLabels[location.pathname],
  );
  const categories = data ?? [];
  const { cart, update } = useShoppingBag();
  const [bagNotice, setBagNotice] = useState("");
  const [result, setResult] = useState<OrderResult | null>(() =>
    readLocal("microstore-last-order", null),
  );
  const { pending, send, rejection } = useOrderSubmission(
    (recorded, purchased) => {
      if (
        readLocal<OrderResult | null>("microstore-last-order", null)?.code ===
        recorded.code
      ) {
        setResult(recorded);
        return;
      }
      localStorage.setItem("microstore-last-order", JSON.stringify(recorded));
      setResult(recorded);
      update((items) =>
        items.flatMap((item) => {
          const ordered = purchased.find(
            (line) => line.variant_id === item.variant_id,
          );
          if (!ordered) return [item];
          const quantity = item.quantity - ordered.quantity;
          return quantity > 0 ? [{ ...item, quantity }] : [];
        }),
      );
      window.scrollTo(0, 0);
    },
  );
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === "microstore-last-order")
        setResult(readLocal("microstore-last-order", null));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const previousPath = useRef(location.pathname);
  useEffect(() => {
    if (previousPath.current !== location.pathname) {
      const sameResults =
        previousPath.current.replace(/\/filtros$/, "") ===
        location.pathname.replace(/\/filtros$/, "");
      previousPath.current = location.pathname;
      if (sameResults) return;
      document.getElementById("shop-content")?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [location.pathname]);
  const confirmation = result && (
    <OrderConfirmation
      result={result}
      onHide={() => {
        setResult(null);
        localStorage.removeItem("microstore-last-order");
      }}
    />
  );
  if (
    store?.catalog_enabled === 0 &&
    !location.pathname.startsWith("/pedido/") &&
    !(pending && location.pathname === "/carrito")
  ) {
    return (
      <main className="market-wrap market-page">
        <h1>Catálogo deshabilitado</h1>
        <p>Los pedidos online nuevos están pausados.</p>
        <ErrorBox message={rejection} />
        {confirmation}
        {pending && (
          <p>
            <Link to="/carrito">Verificar mi pedido</Link>
          </p>
        )}
        <Link to="/admin">Administración</Link>
      </main>
    );
  }
  if (
    store?.orders_enabled === 0 &&
    location.pathname === "/carrito" &&
    !pending
  )
    return <Navigate replace to="/catalogo" />;
  if (
    location.pathname === "/" &&
    ["#contacto", "#categorias"].includes(location.hash)
  )
    return (
      <Navigate
        replace
        to={location.hash === "#contacto" ? "/contacto" : "/categorias"}
      />
    );
  return (
    <div className="storefront market">
      <a href="#shop-content" className="market-skip">
        Saltar al contenido
      </a>
      <ShopHeader
        categories={categories}
        quantity={cart.reduce((sum, item) => sum + item.quantity, 0)}
      />
      {store?.maintenance_mode === 1 && (
        <div className="market-wrap market-alert">
          La tienda está en mantenimiento. Puedes explorar los productos. Las
          solicitudes se reanudarán cuando el comercio reactive la atención.
        </div>
      )}
      {pending && location.pathname !== "/carrito" && (
        <div className="market-wrap market-alert">
          Quedó un pedido por verificar.{" "}
          <Link to="/carrito">Volver a mi bolsa</Link>
        </div>
      )}
      {!pending &&
        result &&
        ["/", "/catalogo", "/categorias"].includes(location.pathname) && (
          <div className="market-wrap">{confirmation}</div>
        )}
      <div id="shop-content" tabIndex={-1}>
        {children ?? (
          <Routes>
            <Route index element={<HomePage />} />
            <Route
              path="catalogo"
              element={<CatalogPage categories={categories} />}
            />
            <Route
              path="catalogo/filtros"
              element={<CatalogPage categories={categories} edit />}
            />
            <Route
              path="categorias"
              element={
                <DepartmentsPage
                  categories={categories}
                  error={error}
                  loading={loading}
                />
              }
            />
            <Route
              path="categorias/:categoryId"
              element={<CatalogPage categories={categories} />}
            />
            <Route
              path="categorias/:categoryId/filtros"
              element={<CatalogPage categories={categories} edit />}
            />
            <Route
              path="producto/:slug"
              element={
                <ProductPage
                  cart={cart}
                  onAdd={(variant, quantity) => {
                    setBagNotice("");
                    return update((items) => addItem(items, variant, quantity));
                  }}
                />
              }
            />
            <Route path="como-comprar" element={<ShoppingHelpPage />} />
            <Route path="contacto" element={<ShoppingHelpPage contact />} />
            <Route
              path="checkout"
              element={<Navigate to="/carrito" replace />}
            />
            <Route
              path="carrito"
              element={
                <main
                  className="market-wrap market-page market-cart"
                  aria-label="Mi bolsa de compras"
                >
                  <Crumbs current="Mi bolsa" />
                  <h1>Mi bolsa de compras</h1>
                  {!pending && !rejection && confirmation}
                  <ErrorBox message={rejection} />
                  {pending ? (
                    <section
                      className="checkout-panel"
                      aria-labelledby="pending-order-title"
                    >
                      <h2 id="pending-order-title">Pedido por verificar</h2>
                      <Form
                        submit="Verificar pedido"
                        submitDisabled={!navigator.onLine}
                        onSubmit={() => send(pending)}
                      >
                        <p role="status">
                          Falta confirmar si la tienda recibió tu solicitud.
                          Cuando tengas conexión, verifica el pedido desde este
                          navegador. Si ya se registró, recuperarás su número.
                          Si aún no llegó, se enviará una sola vez.
                        </p>
                      </Form>
                    </section>
                  ) : cart.length > 0 ? (
                    <div className="bag-layout">
                      <section aria-label="Artículos en tu bolsa">
                        <PublicCartLines items={cart} setItems={update} />
                        <Link to="/catalogo" className="market-back">
                          Seguir comprando
                        </Link>
                      </section>
                      <section className="checkout-panel">
                        <h2>Datos de tu pedido</h2>
                        <CheckoutForm
                          cart={cart}
                          onUpdate={update}
                          onSend={send}
                          onBagNotice={setBagNotice}
                        />
                      </section>
                    </div>
                  ) : !result ? (
                    <>
                      {bagNotice && <p className="notice">{bagNotice}</p>}
                      <Empty
                        title="Tu bolsa está vacía"
                        description="Elige un producto del catálogo para iniciar tu pedido."
                        action={
                          <Link className="market-primary" to="/catalogo">
                            Explorar productos <ArrowRight size={16} />
                          </Link>
                        }
                      />
                    </>
                  ) : (
                    <Link className="market-back" to="/catalogo">
                      Seguir comprando
                    </Link>
                  )}
                </main>
              }
            />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        )}
      </div>
      <ShopFooter />
    </div>
  );
}
