import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ShieldCheck, ShoppingBag, Wallet } from "lucide-react";
import { can, useApp } from "../../core/context";
import { api, command, clientBranch } from "../../core/api";
import { money } from "../../core/format";
import { useData } from "../../core/hooks";
import { Button, ErrorBox, Modal, PageHeading } from "../../components";
import { CartLines } from "../checkout/CartLines";
import { basket, addItem, type CartItem } from "../checkout/cart";
import { readSavedCart } from "../checkout/saved-cart";
import { OrderDetailModal } from "../orders";
import { useCheckoutRecovery } from "../checkout/checkout-recovery";
import { PosCheckout, type PosPayload } from "./PosCheckout";
import { reconcileSale, type RegisterReview } from "../checkout/sale-review";
import { RegisterCatalog, type RegisterProduct } from "./RegisterCatalog";
import { SaleReceipt } from "./SaleReceipt";

export function PosPage() {
  const { revision, refresh, user, store } = useApp(),
    actorScope =
      user.id +
      (clientBranch() && clientBranch() !== "principal"
        ? ":" + clientBranch()
        : ""),
    { data: held } = useData<any[]>("/pos/held", revision),
    { data: customers } = useData<any[]>("/admin/customers", revision),
    [cancelTicket, setCancelTicket] = useState<{
      id: string;
      name: string;
    } | null>(null),
    [ticketName, setTicketName] = useState(""),
    [heldId, setHeldId] = useState(
      sessionStorage.getItem("microstore-held:" + actorScope) ?? "",
    ),
    [customer, setCustomer] = useState(
      sessionStorage.getItem("microstore-pos-customer:" + actorScope) ?? "",
    ),
    { data: categories } = useData<any[]>("/admin/categories", revision),
    {
      data: cash,
      error: cashError,
      loading: cashLoading,
    } = useData("/admin/cash/current", revision),
    [cart, setCart] = useState<CartItem[]>(() =>
      readSavedCart(() =>
        sessionStorage.getItem("microstore-pos-cart:" + actorScope),
      ),
    ),
    [review, setReview] = useState<RegisterReview | null>(null),
    [reviewing, setReviewing] = useState(false),
    [reviewMessage, setReviewMessage] = useState(""),
    [section, setSection] = useState<"catalog" | "sale">("catalog"),
    [receipt, setReceipt] = useState<any>(() => {
      try {
        const durable = localStorage.getItem(
          "microstore-receipt:" + actorScope,
        );
        if (durable) return JSON.parse(durable);
        const saved = JSON.parse(
          sessionStorage.getItem("microstore-last-receipt") ?? "null",
        );
        return saved?.actor === user.id &&
          (saved.result?.branch_id ?? "principal") ===
            (clientBranch() ?? "principal")
          ? saved.result
          : null;
      } catch {
        return null;
      }
    });
  const {
    pending: restored,
    submit: sendCheckout,
    error: recoveryError,
  } = useCheckoutRecovery<PosPayload>(
    "microstore-pos-pending:" + actorScope,
    "/pos/checkout",
    user.id,
  );
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === "microstore-receipt:" + actorScope) {
        setReceipt(event.newValue ? JSON.parse(event.newValue) : null);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [user.id]);
  useEffect(() => {
    sessionStorage.setItem(
      "microstore-pos-cart:" + actorScope,
      JSON.stringify(cart),
    );
  }, [user.id, cart]);
  const dismissReceipt = () => {
    localStorage.removeItem("microstore-receipt:" + actorScope);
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
      setReviewMessage(
        [conflict, (e as Error).message].filter(Boolean).join(" "),
      );
      refresh();
    } finally {
      setReviewing(false);
    }
  }
  useEffect(() => {
    sessionStorage.setItem("microstore-held:" + actorScope, heldId);
  }, [actorScope, heldId]);
  useEffect(() => {
    sessionStorage.setItem("microstore-pos-customer:" + actorScope, customer);
  }, [actorScope, customer]);
  const quantity = cart.reduce((sum, item) => sum + item.quantity, 0);
  const current = cash?.current,
    subtotal = cart.reduce((s, i) => s + i.expected_price * i.quantity, 0);
  if (store?.pos_enabled === 0 && !restored)
    return <p>El punto de venta está deshabilitado.</p>;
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
      <ErrorBox message={recoveryError || cashError} />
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
        <RegisterCatalog
          categories={categories ?? []}
          cart={cart}
          add={(variant) => setCart((items) => addItem(items, variant))}
        />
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
          <label>
            Cliente de la venta
            <select
              value={customer}
              onChange={(e) => setCustomer(e.target.value)}
            >
              <option value="">Cliente ocasional</option>
              {customers?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {!heldId && cart.length > 0 && (
            <details>
              <summary>Poner ticket en espera</summary>
              <label>
                Nombre del ticket
                <input
                  value={ticketName}
                  onChange={(e) => setTicketName(e.target.value)}
                  maxLength={200}
                />
              </label>
              <Button
                disabled={!ticketName.trim()}
                onClick={async () => {
                  try {
                    await command("/pos/held", {
                      name: ticketName.trim(),
                      items: basket(cart),
                      ...(customer ? { customer_id: customer } : {}),
                    });
                    setCart([]);
                    setCustomer("");
                    setTicketName("");
                    refresh();
                  } catch (e) {
                    setReviewMessage((e as Error).message);
                  }
                }}
              >
                Pausar ticket
              </Button>
            </details>
          )}
          {!cart.length &&
            held?.map((t) => (
              <div key={t.id} className="row-actions">
                <Button
                  variant="secondary"
                  disabled={reviewing}
                  onClick={async () => {
                    setReviewing(true);
                    try {
                      const products = await api<RegisterProduct[]>(
                        "/admin/products?held_id=" + encodeURIComponent(t.id),
                      );
                      const lines = t.items.map((line: CartItem) => {
                        const p = products?.find(
                          (p) => p.id === line.variant_id,
                        );
                        return {
                          ...line,
                          name: p?.name ?? "Producto retirado",
                          attributes: p?.attributes ?? "",
                          sku: p?.sku ?? "",
                          available: p?.available ?? 0,
                          image_key: p?.image_key,
                        };
                      });
                      setCart(lines);
                      setCustomer(t.customer_id ?? "");
                      setHeldId(t.id);
                      setTicketName(t.name);
                    } catch (e) {
                      setReviewMessage((e as Error).message);
                    } finally {
                      setReviewing(false);
                    }
                  }}
                >
                  Retomar {t.name}
                </Button>
                {(t.actor_id === user.id || can(user, "finance")) && (
                  <Button
                    variant="ghost compact"
                    onClick={() => setCancelTicket(t)}
                  >
                    Cancelar ticket
                  </Button>
                )}
              </div>
            ))}
          {heldId && (
            <p>
              Ticket en espera ·{" "}
              {ticketName || held?.find((t) => t.id === heldId)?.name}
            </p>
          )}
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
      {cancelTicket && (
        <Modal
          title="¿Cancelar ticket en espera?"
          onClose={() => setCancelTicket(null)}
        >
          <p>
            Se descartará {cancelTicket.name}. No se realizará ningún cobro.
          </p>
          <Button variant="secondary" onClick={() => setCancelTicket(null)}>
            Conservar
          </Button>
          <Button
            onClick={async () => {
              try {
                await command("/pos/held/" + cancelTicket.id, {}, "DELETE");
                if (heldId === cancelTicket.id) setHeldId("");
                setReviewMessage("");
                refresh();
              } catch (e) {
                setReviewMessage((e as Error).message);
              }
              setCancelTicket(null);
            }}
          >
            Confirmar cancelación
          </Button>
        </Modal>
      )}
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
                setHeldId("");
                setCustomer("");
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
            sendCheckout<any>(
              {
                ...payload,
                ...(heldId ? { held_id: heldId } : {}),
                ...(customer ? { customer_id: customer } : {}),
              },
              (result) => {
                localStorage.setItem(
                  "microstore-receipt:" + actorScope,
                  JSON.stringify(result),
                );
                setReview(null);
                setSection("catalog");
                setReviewMessage("");
                setCart([]);
                setHeldId("");
                setCustomer("");
                sessionStorage.removeItem("microstore-pos-cart:" + actorScope);
                sessionStorage.removeItem("microstore-last-receipt");
                setReceipt(result);
                refresh();
              },
            )
          }
        />
      )}
      {receipt && !receipt.detail && !restored && !review && (
        <SaleReceipt
          receipt={receipt}
          onClose={dismissReceipt}
          onView={() => {
            const id = receipt.id;
            dismissReceipt();
            setReceipt({ detail: id });
          }}
        />
      )}
      {receipt?.detail && (
        <OrderDetailModal id={receipt.detail} onClose={dismissReceipt} />
      )}
    </>
  );
}
