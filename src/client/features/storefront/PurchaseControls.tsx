import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Minus, Plus, ShoppingBag } from "lucide-react";
import { MAX_CART_LINES, MAX_LINE_QUANTITY } from "../../../shared/cart-limits";
import { api } from "../../core/api";
import { remainingQuantity, type CartItem } from "../checkout/cart";
import type { Offer, Variant } from "./shop-types";

export function PurchaseControls({
  variant,
  cart,
  onAdd,
  onOfferChange,
}: {
  variant: Variant;
  cart: CartItem[];
  onAdd: (variant: Variant, quantity: number) => boolean;
  onOfferChange: (offer: Offer) => void;
}) {
  const [draft, setDraft] = useState("1");
  const [message, setMessage] = useState("");
  const [added, setAdded] = useState(0);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const inputId = useId();
  const quantity = Number(draft);
  const line = cart.find((item) => item.variant_id === variant.id);
  const inBag = line?.quantity ?? 0;
  const priceNeedsReview = !!line && line.expected_price !== variant.price;
  const remaining = remainingQuantity(cart, variant);
  const valid =
    Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= remaining;

  useEffect(() => {
    setAdded(0);
    setMessage("");
    setBusy(false);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [variant.id]);

  function change(value: string) {
    setDraft(value);
    setAdded(0);
    setMessage("");
  }

  function handleBlur() {
    if (remaining <= 0) return;
    const raw = draft.trim();
    const num = Number(raw);
    if (!raw || !Number.isFinite(num) || num < 1) {
      setDraft("1");
      return;
    }
    const clamped = Math.min(remaining, Math.max(1, Math.round(num)));
    if (String(clamped) !== draft) {
      setDraft(String(clamped));
    }
  }

  async function add() {
    if (!valid || priceNeedsReview || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setAdded(0);
    setMessage("");
    try {
      const [offer] = await api<Offer[]>("/public/availability", {
        method: "POST",
        body: JSON.stringify([variant.id]),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const latest = offer ?? { ...variant, available: 0 };
      onOfferChange(latest);
      if (latest.price !== variant.price) {
        setMessage("El precio cambió. Revisa el nuevo precio antes de añadir.");
      } else if (!onAdd({ ...variant, ...latest }, quantity)) {
        setMessage(
          "La cantidad disponible cambió. Revisa el límite de esta variante.",
        );
      } else {
        setDraft("1");
        setAdded(quantity);
      }
    } catch (error) {
      if (!controller.signal.aborted) setMessage((error as Error).message);
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  let stock =
    variant.available === 1
      ? "Última unidad disponible"
      : variant.available + " unidades disponibles";
  if (variant.available <= 0) stock = "Esta variante está agotada.";
  else if (inBag > variant.available)
    stock =
      "Ahora quedan " + variant.available + ". Revisa la cantidad en tu bolsa.";
  else if (!remaining && inBag > 0)
    stock = "Ya alcanzaste el máximo para esta variante.";
  else if (!remaining)
    stock = "Tu bolsa alcanzó el límite de " + MAX_CART_LINES + " variantes.";
  else if (inBag > 0 || variant.available > MAX_LINE_QUANTITY)
    stock =
      "Puedes añadir hasta " +
      remaining +
      (remaining === 1 ? " unidad más." : " unidades más.");

  if (variant.counted === 0 && variant.available > 0 && !inBag)
    stock = "Disponible sin conteo de unidades.";
  return (
    <form
      className="purchase-controls"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
      noValidate
    >
      <p id={inputId + "-stock"}>
        {inBag > 0 && <strong>{inBag} en tu bolsa. </strong>}
        {stock}
      </p>
      {remaining > 0 && (
        <>
          <label htmlFor={inputId}>Cantidad a añadir</label>
          <div className="purchase-stepper">
            <button
              type="button"
              aria-label="Disminuir cantidad"
              disabled={busy || quantity <= 1}
              onClick={() =>
                change(
                  String(
                    Math.max(1, Math.min(remaining, Math.ceil(quantity) - 1)),
                  ),
                )
              }
            >
              <Minus size={17} />
            </button>
            <input
              type="number"
              inputMode="numeric"
              id={inputId}
              min={1}
              max={remaining}
              step={1}
              disabled={busy}
              value={draft}
              aria-invalid={!valid}
              aria-describedby={
                inputId + "-stock" + (valid ? "" : " " + inputId + "-error")
              }
              onChange={(e) => change(e.target.value)}
              onBlur={handleBlur}
            />
            <button
              type="button"
              aria-label="Aumentar cantidad"
              disabled={busy || quantity >= remaining}
              onClick={() =>
                change(
                  String(
                    Math.min(remaining, Math.max(1, Math.floor(quantity) + 1)),
                  ),
                )
              }
            >
              <Plus size={17} />
            </button>
          </div>
          {!valid && (
            <p className="purchase-error" id={inputId + "-error"}>
              Ingresa una cantidad entera entre 1 y {remaining}.
            </p>
          )}
        </>
      )}
      <div className="purchase-actions">
        <button
          type="submit"
          className="market-primary"
          disabled={busy || !valid || priceNeedsReview}
        >
          <ShoppingBag size={18} />{" "}
          {busy ? "Comprobando…" : "Añadir a mi bolsa"}
        </button>
        {inBag > 0 && (
          <Link className="market-back" to="/carrito">
            Ver mi bolsa
          </Link>
        )}
      </div>
      {priceNeedsReview && (
        <p className="purchase-error">
          El precio cambió desde que añadiste esta variante. Revisa el precio en
          tu bolsa para añadir más.
        </p>
      )}
      <div role="status" aria-live="polite" className="purchase-feedback">
        {added > 0 && (
          <span>
            <CheckCircle2 size={17} />
            {added === 1
              ? "Añadiste 1 unidad a tu bolsa."
              : "Añadiste " + added + " unidades a tu bolsa."}
          </span>
        )}
        {message && <span className="purchase-error">{message}</span>}
      </div>
    </form>
  );
}
