import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Store, Truck } from "lucide-react";
import { normalizeCustomerPhone } from "../../../shared/phone";
import { useApp } from "../../core/context";
import { ApiError, api } from "../../core/api";
import { money } from "../../core/format";
import { useData } from "../../core/hooks";
import {
  Button,
  ChoiceCards,
  ErrorBox,
  Field,
  Form,
  type ChoiceOption,
} from "../../components";
import { reconcileSale } from "../checkout/sale-review";
import { basket, type CartItem } from "../checkout/cart";
import type { Offer } from "./shop-types";
import type { OrderRequest } from "./use-order-submission";

type Quote = { total: number; subtotal: number; delivery_fee: number };
type Zone = { id: string; name: string; fee: number };

export function CheckoutForm({
  cart,
  onSend,
  onUpdate,
  onBagNotice,
}: {
  cart: CartItem[];
  onUpdate: (change: (items: CartItem[]) => CartItem[]) => void;
  onSend: (payload: OrderRequest) => Promise<void>;
  onBagNotice?: (message: string) => void;
}) {
  const { store, setStore } = useApp();
  const [type, setType] = useState(
      store?.pickup_enabled === 0 ? "DELIVERY" : "PICKUP",
    ),
    [pickup, setPickup] = useState(""),
    [zone, setZone] = useState(""),
    [confirmed, setQuote] = useState<{
      signature: string;
      quote: Quote;
    } | null>(null),
    [quoteError, setQuoteError] = useState(""),
    [quoteRevision, setQuoteRevision] = useState(0),
    [previousTotal, setPreviousTotal] = useState<number | null>(null),
    [reconcileNotes, setReconcileNotes] = useState("");
  const { data: zones, error: zonesError } = useData<Zone[]>(
    "/public/delivery-zones",
    quoteRevision,
  );
  useEffect(() => {
    if (zone && zones && !zones.some((item) => item.id === zone)) setZone("");
  }, [zone, zones]);
  useEffect(() => {
    if (store?.pickup_enabled === 0 && store.delivery_enabled)
      setType("DELIVERY");
    else if (
      store?.pickup_enabled &&
      (store.delivery_enabled === 0 || zones?.length === 0)
    )
      setType("PICKUP");
  }, [store?.pickup_enabled, store?.delivery_enabled, zones]);
  const pickups = (store?.branches ?? []).filter((b: any) => b.pickup_enabled);
  const pickupId = pickups.length === 1 ? pickups[0].id : pickup;
  const signature = JSON.stringify({
    items: basket(cart),
    delivery_type: type,
    ...(type === "PICKUP" && pickupId && pickups.length > 1
      ? { branch_id: pickupId }
      : {}),
    ...(type === "DELIVERY" ? { zone_id: zone } : {}),
  });
  const quantityUnavailable = cart.some(
    (item) => item.quantity > item.available,
  );
  const quote =
    confirmed?.signature === signature && !quantityUnavailable
      ? confirmed.quote
      : null;
  const noFulfillment =
    store?.pickup_enabled === 0 &&
    (store.delivery_enabled === 0 || zones?.length === 0);
  useEffect(() => {
    let alive = true;
    setQuote(null);
    setQuoteError("");
    if (type === "DELIVERY" && !zone) return;
    const timer = setTimeout(
      () =>
        api<Quote>("/public/quote", { method: "POST", body: signature })
          .then((result) => {
            if (alive) setQuote({ signature, quote: result });
          })
          .catch((e) => {
            if (alive) setQuoteError(e.message);
          }),
      200,
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [signature, quoteRevision]);
  const fulfillmentOptions: ChoiceOption[] = [];
  if (store?.pickup_enabled !== 0) {
    fulfillmentOptions.push({
      value: "PICKUP",
      label: "Retiro en tienda",
      description: "Sin costo adicional",
      icon: <Store size={17} />,
    });
  }
  if (store?.delivery_enabled !== 0 && zones?.length) {
    fulfillmentOptions.push({
      value: "DELIVERY",
      label: "Delivery local",
      description: "Tarifa según zona",
      icon: <Truck size={17} />,
    });
  }
  const total =
    quote?.total ??
    cart.reduce((sum, i) => sum + i.expected_price * i.quantity, 0);
  if (noFulfillment)
    return (
      <p>
        La tienda aún no ofrece retiro ni entrega para este pedido.{" "}
        <Link className="market-back" to="/contacto">
          Contactar con la tienda
        </Link>
      </p>
    );
  return (
    <Form
      id="public-checkout"
      submit={
        quote && previousTotal !== null
          ? "Aceptar " + money(quote.total) + " y registrar solicitud"
          : "Registrar y solicitar por WhatsApp"
      }
      submitDisabled={!quote || !navigator.onLine}
      onSubmit={async (f) => {
        if (!quote)
          throw new Error(
            "Espera la cotización actualizada antes de continuar.",
          );
        const phone = normalizeCustomerPhone(String(f.get("phone") ?? ""));
        if (!phone)
          throw new Error(
            "Ingresa un celular boliviano de ocho dígitos que empiece por 6 o 7.",
          );
        const address = String(f.get("address") ?? "").trim();
        if (type === "DELIVERY" && address.length < 8)
          throw new Error(
            "Ingresa una dirección de entrega más detallada (mínimo 8 caracteres).",
          );
        const payload = {
          items: basket(cart),
          customer: {
            name: String(f.get("name")),
            phone,
          },
          delivery_type: type,
          ...(type === "PICKUP" && pickupId && pickups.length > 1
            ? { branch_id: pickupId }
            : {}),
          expected_fee: quote.delivery_fee,
          ...(type === "DELIVERY" ? { zone_id: zone } : {}),
          address: type === "DELIVERY" ? address : "",
          notes: String(f.get("notes") ?? ""),
        };
        try {
          await onSend(payload);
        } catch (error) {
          if (
            !(error instanceof ApiError) ||
            ![
              "PRICE_CHANGED",
              "DELIVERY_PRICE_CHANGED",
              "INVENTORY_INSUFFICIENT",
              "PRODUCT_UNAVAILABLE",
              "TRANSACTION_CONFLICT",
              "DELIVERY_DISABLED",
              "DELIVERY_INVALID",
            ].includes(error.code)
          )
            throw error;
          setPreviousTotal(quote.total);
          setQuote(null);
          setQuoteError(error.message);
          return;
        }
      }}
    >
      <div className="form-grid">
        <Field label="Tu nombre">
          <input name="name" autoComplete="name" required maxLength={200} />
        </Field>
        <Field label="Celular boliviano">
          <input
            name="phone"
            type="tel"
            autoComplete="tel"
            placeholder="Ej. 70000000"
            required
          />
        </Field>
      </div>
      {type === "PICKUP" && pickups.length > 1 && (
        <Field label="Sucursal de retiro">
          <select
            value={pickup}
            onChange={(e) => setPickup(e.target.value)}
            required
          >
            <option value="">Elige tu sucursal</option>
            {pickups.map((b: any) => (
              <option key={b.id} value={b.id}>
                {b.name} · {b.address}
              </option>
            ))}
          </select>
        </Field>
      )}
      <ChoiceCards
        label="¿Cómo prefieres recibirlo?"
        name="fulfillment_mode"
        value={type}
        onChange={setType}
        columns={fulfillmentOptions.length > 1 ? 2 : 1}
        options={fulfillmentOptions}
      />
      {type === "DELIVERY" && (
        <>
          <Field label="Zona de entrega">
            <select
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              required
            >
              <option value="">Selecciona tu zona</option>
              {zones?.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name} · {money(z.fee)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Dirección y referencias">
            <textarea
              name="address"
              required
              maxLength={500}
              autoComplete="street-address"
            />
          </Field>
        </>
      )}
      <Field label="Nota para la tienda (opcional)">
        <textarea name="notes" maxLength={500} rows={2} />
      </Field>
      <ErrorBox
        message={quoteError || (type === "DELIVERY" ? zonesError : "")}
      />
      {(quoteError ||
        quantityUnavailable ||
        (type === "DELIVERY" && zonesError)) && (
        <Button
          type="button"
          variant="secondary"
          onClick={async () => {
            try {
              const [settings, latest] = await Promise.all([
                api("/public/store"),
                api<Offer[]>("/public/availability", {
                  method: "POST",
                  body: JSON.stringify(cart.map((item) => item.variant_id)),
                }),
              ]);
              setStore(settings);
              if (type === "DELIVERY" && !settings.delivery_enabled)
                setType("PICKUP");
              if (type === "PICKUP" && !settings.pickup_enabled)
                setType("DELIVERY");
              let changes: string[] = [];
              let emptyBag = false;
              onUpdate((current) => {
                const reconciled = reconcileSale(current, latest);
                changes = reconciled.changes;
                emptyBag = reconciled.cart.length === 0;
                return reconciled.cart;
              });
              if (emptyBag && changes.length) {
                onBagNotice?.(changes.join(" "));
              } else {
                setReconcileNotes(changes.join(" "));
                onBagNotice?.("");
              }
              setQuoteRevision((value) => value + 1);
            } catch (e) {
              setQuoteError((e as Error).message);
            }
          }}
        >
          Revisar precios y disponibilidad actuales
        </Button>
      )}
      {reconcileNotes && <p className="info-note">{reconcileNotes}</p>}
      <p className="info-note">
        {quote
          ? "Total calculado por la tienda. Subtotal " +
            money(quote.subtotal) +
            " · Entrega " +
            money(quote.delivery_fee)
          : type === "DELIVERY" && !zone
            ? "Selecciona tu zona de entrega para calcular el total."
            : quoteError || quantityUnavailable
              ? "Revisa la disponibilidad y los precios para continuar."
              : "Consultando el total con la tienda…"}
      </p>
      {previousTotal !== null && quote && (
        <p role="status" className="notice">
          Total anterior: {money(previousTotal)}. Total actualizado:{" "}
          {money(quote.total)}. Revisa los artículos y confirma el total para
          registrar tu solicitud.
        </p>
      )}
      <div className="cart-total">
        <span>{quote ? "Total del pedido" : "Subtotal de referencia"}</span>
        <strong>{money(total)}</strong>
      </div>
      <label className="checkbox">
        <input type="checkbox" required />
        <span>
          Acepto los{" "}
          <Link to="/terminos" target="_blank">
            términos de compra
          </Link>{" "}
          y el uso de mis datos para gestionar este pedido, según la{" "}
          <Link to="/privacidad" target="_blank">
            política de privacidad
          </Link>
          .
        </span>
      </label>
      <p className="info-note">
        Las unidades se reservan cuando la tienda confirma el pedido. Después de
        registrar tu solicitud podrás coordinar por WhatsApp.
      </p>
    </Form>
  );
}
