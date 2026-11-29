import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Wallet,
} from "lucide-react";
import { can, useApp } from "../../core/context";
import { api } from "../../core/api";
import { money } from "../../core/format";
import { useData } from "../../core/hooks";
import {
  Button,
  Empty,
  ErrorBox,
  Loading,
  Modal,
  PageHeading,
  ProductArt,
  SearchBox,
} from "../../components";
import { foldSearch, matchesVariant } from "../../../shared/product-search";
import {
  CartLines,
  addItem,
  remainingQuantity,
  type CartItem,
} from "../storefront/CartLines";
import { readSavedCart } from "../storefront/saved-cart";
import { OrderDetailModal } from "../orders";
import { useCheckoutRecovery } from "./checkout-recovery";
import { PosCheckout, type PosPayload } from "./PosCheckout";
import { reconcileSale, type RegisterReview } from "./sale-review";

export function PosPage() {
  const { revision, refresh, user } = useApp(),
    {
      data: products,
      error,
      loading,
    } = useData<any[]>("/admin/products", revision),
    { data: categories } = useData<any[]>("/admin/categories", revision),
    {
      data: cash,
      error: cashError,
      loading: cashLoading,
    } = useData("/admin/cash/current", revision),
    [search, setSearch] = useState(""),
    [category, setCategory] = useState(""),
    [cart, setCart] = useState<CartItem[]>(() =>
      readSavedCart(() =>
        sessionStorage.getItem("microstore-pos-cart:" + user.id),
      ),
    ),
    [review, setReview] = useState<RegisterReview | null>(null),
    [reviewing, setReviewing] = useState(false),
    [reviewMessage, setReviewMessage] = useState(""),
    [section, setSection] = useState<"catalog" | "sale">("catalog"),
    [receipt, setReceipt] = useState<any>(() => {
      try {
        const durable = localStorage.getItem("microstore-receipt:" + user.id);
        if (durable) return JSON.parse(durable);
        const saved = JSON.parse(
          sessionStorage.getItem("microstore-last-receipt") ?? "null",
        );
        return saved?.actor === user.id ? saved.result : null;
      } catch {
        return null;
      }
    });
  const {
    pending: restored,
    submit: sendCheckout,
    error: recoveryError,
  } = useCheckoutRecovery<PosPayload>(
    "microstore-pos-pending:" + user.id,
    "/pos/checkout",
    user.id,
  );
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === "microstore-receipt:" + user.id) {
        setReceipt(event.newValue ? JSON.parse(event.newValue) : null);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [user.id]);
  useEffect(() => {
    sessionStorage.setItem(
      "microstore-pos-cart:" + user.id,
      JSON.stringify(cart),
    );
  }, [user.id, cart]);
  const dismissReceipt = () => {
    localStorage.removeItem("microstore-receipt:" + user.id);
    sessionStorage.removeItem("microstore-last-receipt");
    setReceipt(null);
  };
  const [confirmClear, setConfirmClear] = useState(false);
  async function reviewSale(conflict = "") {
    if (reviewing || !cart.length) return;
    setReviewing(true);
    setReviewMessage(conflict);
    try {
      const latest = await api<RegisterReview>("/pos/review", {
        method: "POST",
        body: JSON.stringify(cart.map((line) => line.variant_id)),
      });
      const result = reconcileSale(cart, latest.offers);
      setCart(result.cart);
      if (result.changes.length || conflict) {
        setReviewMessage(
          [conflict, ...result.changes].filter(Boolean).join(" ") +
            (result.cart.length
              ? " Revisa el total y vuelve a pulsar Cobrar."
              : ""),
        );
        refresh();
      } else if (!Object.values(latest.methods).some(Boolean)) {
        setReviewMessage(
          "No hay medios de pago habilitados. Consulta con administración.",
        );
      } else {
        setReview(latest);
      }
    } catch (e) {
      setReviewMessage([conflict, (e as Error).message].filter(Boolean).join(" "));
      refresh();
    } finally {
      setReviewing(false);
    }
  }
  const quantity = cart.reduce((sum, item) => sum + item.quantity, 0);
  const current = cash?.current,
    subtotal = cart.reduce((s, i) => s + i.expected_price * i.quantity, 0),
    words = foldSearch(search.trim()).split(/\s+/),
    items =
      products?.filter(
        (p) =>
          p.active &&
          matchesVariant(words, p) &&
          (!category || p.category_id === category),
      ) ?? [];
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        document.querySelector<HTMLInputElement>(".pos-search input")?.focus();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
  return (
    <>
      <PageHeading
        title="Punto de venta"
        description="Busca por nombre, variante, SKU o código de barras."
        actions={
          <span className={"badge " + (current ? "confirmed" : "cancelled")}>
            <i />
            {current
              ? "Caja abierta · " + current.register_name
              : cashLoading
                ? "Consultando caja…"
                : cashError
                  ? "Caja sin verificar"
                  : "Caja cerrada"}
          </span>
        }
      />
      <ErrorBox message={recoveryError || error || cashError} />
      {!current && !cashLoading && !cashError && (
        <div className="notice">
          Necesitas abrir una sesión de caja para finalizar ventas.{" "}
          <Link to="/admin/caja">Abrir mi caja →</Link>
        </div>
      )}
      <nav className="pos-mobile-nav" aria-label="Pasos de la venta">
        <button
          type="button"
          aria-pressed={section === "catalog"}
          onClick={() => setSection("catalog")}
        >
          Productos
        </button>
        <button
          type="button"
          aria-pressed={section === "sale"}
          onClick={() => setSection("sale")}
        >
          Venta actual ({quantity}) ·{" "}
          <span className="pos-nav-amount">{money(subtotal)}</span>
        </button>
      </nav>
      <div className="pos-layout" data-section={section} inert={reviewing}>
        <section className="pos-catalog">
          <div className="pos-search">
            <SearchBox
              value={search}
              onChange={setSearch}
              placeholder="Buscar nombre, SKU o código de barras (F2)…"
            />
          </div>
          <div className="category-filters">
            <button
              className={!category ? "active" : ""}
              aria-pressed={!category}
              onClick={() => setCategory("")}
            >
              Todos los productos
            </button>
            {categories?.map((c) => (
              <button
                key={c.id}
                className={category === c.id ? "active" : ""}
                aria-pressed={category === c.id}
                onClick={() => setCategory(c.id)}
              >
                {c.name}
              </button>
            ))}
          </div>
          {loading ? (
            <Loading />
          ) : items.length ? (
            <div className="pos-products">
              {items.map((p) => (
                <button
                  className="pos-product"
                  key={p.id}
                  disabled={remainingQuantity(cart, p) === 0}
                  onClick={() => setCart((items) => addItem(items, p))}
                >
                  <ProductArt product={p} />
                  <div>
                    <strong>{p.name}</strong>
                    <small>{p.attributes}</small>
                    <div>
                      <b>{money(p.price)}</b>
                      <span className={p.available <= p.minimum ? "low" : ""}>
                        {p.available <= 0
                          ? "Agotado"
                          : remainingQuantity(cart, p) === 0
                            ? "Máximo en la venta"
                            : remainingQuantity(cart, p) + " disponibles"}
                      </span>
                    </div>
                  </div>
                  <span className="add-product">
                    <Plus size={15} />
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <Empty
              title="No encontramos productos"
              description={
                can(user, "finance")
                  ? "Prueba otra búsqueda o añade productos al catálogo."
                  : "Prueba con el nombre, la variante o el SKU."
              }
            />
          )}
        </section>
        <aside className="pos-cart">
          <div className="pos-cart-heading">
            <div>
              <ShoppingBag size={20} />
              <h2>Venta actual</h2>
              <span>{quantity}</span>
            </div>
            {cart.length > 0 && (
              <button
                className="text-button"
                onClick={() => setConfirmClear(true)}
              >
                Vaciar
              </button>
            )}
          </div>
          <div className="cart-customer">
            <span className="avatar small">CO</span>
            <div>
              <strong>Cliente ocasional</strong>
              <small>Venta presencial</small>
            </div>
          </div>
          {cart.length ? (
            <CartLines items={cart} setItems={setCart} />
          ) : (
            <div className="cart-empty">
              <ShoppingBag size={42} strokeWidth={1.1} />
              <h3>Una nueva venta te espera</h3>
              <p>
                Añade productos del catálogo
                <br />
                para comenzar.
              </p>
            </div>
          )}
          <div className="cart-checkout">
            <form
              id="pos-review"
              onSubmit={(e) => {
                e.preventDefault();
                void reviewSale();
              }}
            />
            <div>
              <span>Subtotal</span>
              <strong>{money(subtotal)}</strong>
            </div>
            <div>
              <span>Artículos</span>
              <strong>
                {quantity} {quantity === 1 ? "unidad" : "unidades"}
              </strong>
            </div>
            <div className="cart-total">
              <span>Total</span>
              <strong>{money(subtotal)}</strong>
            </div>
            <Button
              disabled={
                !cart.length || !current || !navigator.onLine || reviewing
              }
              form="pos-review"
              type="submit"
            >
              <Wallet size={18} />
              {reviewing ? "Revisando venta…" : "Cobrar " + money(subtotal)}
              <ArrowRight size={17} />
            </Button>
            {reviewMessage && (
              <p role="status" className="notice">
                {reviewMessage}
              </p>
            )}
            <small>
              <ShieldCheck size={13} />
              Comprobante comercial no fiscal
            </small>
          </div>
        </aside>
      </div>
      {confirmClear && (
        <Modal title="¿Vaciar la venta?" onClose={() => setConfirmClear(false)}>
          <p>Se quitarán los {quantity} artículos de esta venta.</p>
          <div className="form-footer">
            <Button variant="secondary" onClick={() => setConfirmClear(false)}>
              Conservar artículos
            </Button>
            <Button
              onClick={() => {
                setCart([]);
                setConfirmClear(false);
                setReviewMessage("");
              }}
            >
              Vaciar venta
            </Button>
          </div>
        </Modal>
      )}
      {(review || restored) && (
        <PosCheckout
          items={cart}
          total={subtotal}
          review={
            review ?? {
              session_id: restored!.session_id,
              methods: { payment_cash: 1, payment_qr: 1, payment_transfer: 1 },
            }
          }
          restored={restored}
          onConflict={(err) => {
            setReview(null);
            setSection("sale");
            if (err.code === "INVENTORY_INSUFFICIENT" && cart.length) {
              void reviewSale(err.message);
            } else {
              setReviewMessage(err.message);
              refresh();
            }
          }}
          onClose={() => setReview(null)}
          onSend={(payload) =>
            sendCheckout<any>(payload, (result) => {
              localStorage.setItem(
                "microstore-receipt:" + user.id,
                JSON.stringify(result),
              );
              setReview(null);
              setSection("catalog");
              setReviewMessage("");
              setCart([]);
              sessionStorage.removeItem("microstore-pos-cart:" + user.id);
              sessionStorage.removeItem("microstore-last-receipt");
              setReceipt(result);
              refresh();
            })
          }
        />
      )}
      {receipt && !receipt.detail && !restored && !review && (
        <Modal title="Venta registrada" onClose={dismissReceipt}>
          <div className="sale-success">
            <CheckCircle2 size={50} />
            <h2>¡Listo! Una venta más.</h2>
            <strong>{money(receipt.total)}</strong>
            <p>{receipt.code}</p>
            {receipt.change > 0 && (
              <div className="notice">
                Vuelto: <strong>{money(receipt.change)}</strong>
              </div>
            )}
            <p>El cobro y la salida de inventario quedaron registrados.</p>
            <p className="info-note">
              COMPROBANTE COMERCIAL — NO VÁLIDO COMO FACTURA
            </p>
            <Button
              onClick={() => {
                const id = receipt.id;
                dismissReceipt();
                setReceipt({ detail: id });
              }}
            >
              Ver comprobante
            </Button>
            <Button variant="secondary" onClick={dismissReceipt}>
              Nueva venta
            </Button>
          </div>
        </Modal>
      )}
      {receipt?.detail && (
        <OrderDetailModal id={receipt.detail} onClose={dismissReceipt} />
      )}
    </>
  );
}
