import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  CheckCircle2,
  CircleX,
  Clock3,
  MessageCircle,
  Truck,
} from "lucide-react";
import { pendingRefund } from "../../../shared/order-lifecycle";
import { useApp } from "../../core/context";
import { date, money } from "../../core/format";
import { useData } from "../../core/hooks";
import { Badge, Button, ErrorBox, Loading } from "../../components";

export function TrackingPage() {
  const { store } = useApp();
  const { token } = useParams(),
    [revision, setRevision] = useState(0),
    { data, error, loading } = useData("/public/track/" + token, revision);
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === "visible")
        setRevision((value) => value + 1);
    };
    document.addEventListener("visibilitychange", onReturn);
    return () => document.removeEventListener("visibilitychange", onReturn);
  }, []);
  const StatusIcon =
    data?.status === "CANCELLED"
      ? CircleX
      : data?.status === "FULFILLED"
        ? CheckCircle2
        : data?.status === "OUT_FOR_DELIVERY"
          ? Truck
          : Clock3;
  const pending = data ? pendingRefund(data, data.paid) : 0;
  const unavailable: string[] = data?.unavailable_items ?? [];
  return (
    <main className="market-wrap market-page market-info">
      <div className="panel tracking-card">
        {loading ? (
          <Loading />
        ) : data ? (
          <>
            <StatusIcon size={40} aria-hidden="true" />
            <div className="eyebrow">SEGUIMIENTO DE TU SOLICITUD</div>
            <h1>{data.code}</h1>
            <Badge status={data.status} />
            {data.tracking_expires_at && <p>Este enlace privado vence el {date(data.tracking_expires_at)} (hora de Bolivia). Guarda el código de tu pedido.</p>}
            <p>
              {data.status === "PENDING_CONFIRMATION"
                ? unavailable.length
                  ? `La cantidad solicitada ya no está disponible para ${unavailable.join(", ")}. Tu pedido sigue sin reserva y sin cobro. Coordina una alternativa con la tienda.`
                  : "Tu solicitud quedó registrada. Las unidades se reservan cuando la tienda acepta el pedido. Puedes coordinar por WhatsApp."
                : data.status === "CANCELLED"
                  ? "La solicitud fue cancelada. Comunícate con la tienda si tienes dudas."
                  : data.status === "FULFILLED"
                    ? "La tienda registró la entrega de tus productos. ¡Gracias por tu compra!"
                    : data.status === "READY"
                      ? data.delivery_type === "PICKUP"
                        ? "Tu pedido está listo para retirar en tienda."
                        : "Tu pedido está listo para salir a reparto."
                      : data.status === "OUT_FOR_DELIVERY"
                        ? "Tu pedido está en reparto."
                        : "La tienda reservó tus productos y está preparando tu pedido."}
            </p>
            {unavailable.length > 0 && (
              <Link className="market-back" to="/contacto">
                Contactar con la tienda
              </Link>
            )}
            {Array.isArray(data.items) && data.items.length > 0 && (
              <div className="tracking-breakdown">
                <ul className="tracking-items">
                  {data.items.map((item: any) => (
                    <li key={item.id}>
                      <span>
                        <strong>
                          {item.quantity} × {item.name}
                        </strong>
                        {item.attributes && <small>{item.attributes}</small>}
                      </span>
                      <span>
                        {money(
                          item.unit_price * item.quantity -
                            (item.line_discount ?? 0),
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="tracking-subtotals">
                  <div>
                    <span>Subtotal</span>
                    <span>{money(data.subtotal ?? data.total)}</span>
                  </div>
                  {data.delivery_type === "DELIVERY" && (
                    <div>
                      <span>
                        Delivery
                        {data.delivery_zone_name
                          ? ` (${data.delivery_zone_name})`
                          : ""}
                      </span>
                      <span>{money(data.delivery_fee ?? 0)}</span>
                    </div>
                  )}
                </div>
              </div>
            )}
            <div className="cart-total">
              <span>
                {data.status === "CANCELLED" || data.returned_units
                  ? "Total original"
                  : "Total"}
              </span>
              <strong>{money(data.total)}</strong>
            </div>
            <p className="muted">
              {data.delivery_type === "PICKUP"
                ? "Retiro en tienda"
                : "Delivery" +
                  (data.delivery_zone_name
                    ? ` · ${data.delivery_zone_name}`
                    : "")}{" "}
              · {date(data.created_at)} · {data.branch_name}
              {data.delivery_type === "PICKUP" && data.branch_address
                ? " · " + data.branch_address
                : ""}
            </p>
            {!!data.paid && (
              <p className="notice success">
                Pago recibido · {money(data.total)}
              </p>
            )}
            {data.returned_units > 0 && (
              <p>
                Devolución registrada · {data.returned_units}{" "}
                {data.returned_units === 1 ? "unidad" : "unidades"}
              </p>
            )}
            {pending > 0 && (
              <p className="notice">Reembolso pendiente · {money(pending)}</p>
            )}
            {data.exchange_credit > 0 && (
              <p className="notice success">Crédito aplicado al cambio · {money(data.exchange_credit)}</p>
            )}
            {data.refunded_amount > 0 && (
              <p className="notice success">
                Dinero reembolsado · {money(data.refunded_amount)}
              </p>
            )}
            {data.status === "CANCELLED" && !data.paid && (
              <p>Sin cobro pendiente.</p>
            )}
            {store?.qr_key &&
              store?.payment_qr !== 0 &&
              !data.paid &&
              data.total > 0 &&
              ["CONFIRMED", "READY", "OUT_FOR_DELIVERY"].includes(
                data.status,
              ) && (
                <div className="tracking-payment">
                  <h3>QR bancario del comercio</h3>
                  <img
                    src={"/api/v1/public/images/" + store.qr_key}
                    alt="QR bancario del comercio"
                  />
                  <p className="info-note">
                    Coordina con la tienda antes de pagar. El comercio verifica
                    el abono manualmente; este QR no confirma ni procesa el
                    pago.
                  </p>
                </div>
              )}
            <div className="tracking-actions">
              {data.whatsapp_url && (
                <a
                  className="market-primary"
                  href={data.whatsapp_url}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MessageCircle size={17} />
                  Consultar por WhatsApp
                </a>
              )}
              <Button
                variant="secondary"
                onClick={() => setRevision((r) => r + 1)}
              >
                Actualizar estado
              </Button>
            </div>
          </>
        ) : (
          <>
            <ErrorBox message={error} />
            <Button
              variant="secondary"
              onClick={() => setRevision((value) => value + 1)}
            >
              Volver a intentar
            </Button>
          </>
        )}
      </div>
      <Link to="/catalogo" className="market-back">
        ← Volver al catálogo
      </Link>
    </main>
  );
}
