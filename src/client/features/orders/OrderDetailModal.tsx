import { useState } from "react";
import { ExternalLink, Printer, Wallet } from "lucide-react";
import { can, useApp } from "../../core/context";
import { date, labels, money } from "../../core/format";
import { useData } from "../../core/hooks";
import {
  Badge,
  Button,
  DataTable,
  ErrorBox,
  Loading,
  Modal,
} from "../../components";
import { printReceipt } from "./PaymentFields";
import { nextOrderStatuses } from "../../../shared/order-lifecycle";
import { OrderTransitionDialog } from "./OrderTransitionDialog";
import type { ReturnLine } from "./return-line";
import {
  OrderPaymentDialog,
  RefundDialog,
  type RefundRequest,
} from "./PaymentDialogs";
import { ExchangeDialog } from "./ExchangeDialog";
import { ReturnDialog } from "./ReturnDialog";

export function OrderDetailModal({
  id,
  onClose,
}: {
  id: string;
  onClose: () => void;
}) {
  const { revision, user, store } = useApp(),
    { data: o, error } = useData("/admin/orders/" + id, revision),
    [transition, setTransition] = useState(""),
    [payment, setPayment] = useState(false),
    [returnItem, setReturnItem] = useState<ReturnLine | null>(null),
    [swap, setSwap] = useState<ReturnLine | null>(null),
    [refund, setRefund] = useState<RefundRequest | null>(null);
  if (!o)
    return (
      <Modal title="Pedido" onClose={onClose}>
        <ErrorBox message={error} />
        {!error && <Loading />}
      </Modal>
    );
  return (
    <Modal title={o.code} onClose={onClose} wide>
      <div className="order-top">
        <Badge status={o.status} />
        <span>{date(o.created_at)}</span>
        <span>{o.channel === "POS" ? "Presencial" : "Online"}</span>
      </div>
      <div className="detail-grid">
        <div>
          <small>CLIENTE</small>
          <strong>{o.customer_name || "Cliente ocasional"}</strong>
          <span>{o.customer_phone}</span>
        </div>
        <div>
          <small>{o.channel === "POS" ? "VENTA" : "ENTREGA"}</small>
          <strong>
            {o.channel === "POS"
              ? "En mostrador"
              : o.delivery_type === "PICKUP"
                ? "Retiro en tienda"
                : "Delivery"}
          </strong>
          <span>
            {[o.delivery_zone_name, o.address].filter(Boolean).join(" · ")}
          </span>
        </div>
      </div>
      {o.exchange && (
        <p>
          Crédito del ticket {o.exchange.original_code} aplicado al cambio ·{" "}
          {money(o.exchange.credit)}
        </p>
      )}
      {o.notes && <p className="notice">{o.notes}</p>}
      <DataTable
        mobileCards
        headers={["Producto", "Cantidad", "Precio unitario", "Subtotal", ""]}
      >
        {o.items.map((i: any) => (
          <tr key={i.id}>
            <td>
              <strong>{i.name}</strong>
              <small>
                {i.sku} · {i.attributes}
              </small>
            </td>
            <td data-label="Cantidad">
              {i.quantity}
              {i.returned > 0 && <small>{i.returned} devuelta(s)</small>}
            </td>
            <td data-label="Precio unitario">{money(i.unit_price)}</td>
            <td data-label="Subtotal">
              {money(i.unit_price * i.quantity - i.line_discount)}
            </td>
            <td>
              {o.status === "FULFILLED" &&
                i.returned < i.quantity &&
                can(user, "finance") && (
                  <Button
                    variant="ghost compact"
                    onClick={() => setReturnItem(i)}
                  >
                    Devolver
                  </Button>
                )}
              {o.status === "FULFILLED" &&
                i.returned < i.quantity &&
                can(user, "finance") && (
                  <Button
                    variant="ghost compact"
                    onClick={() => {
                      setSwap(i);
                    }}
                  >
                    Cambiar variante
                  </Button>
                )}
            </td>
          </tr>
        ))}
      </DataTable>
      <div className="order-total">
        {o.delivery_type === "DELIVERY" && (
          <span>Delivery {money(o.delivery_fee)}</span>
        )}
        {o.discount > 0 && <span>Descuento {money(o.discount)}</span>}
        <strong>Total {money(o.total)}</strong>
      </div>
      <div className="payment-summary">
        <Wallet size={20} />
        <div>
          <strong>
            {o.payment
              ? "Cobro confirmado · " +
                (o.payments?.length > 1
                  ? "Pago combinado"
                  : labels[o.payment.method])
              : o.exchange
                ? "Cambio compensado"
                : o.status === "CANCELLED"
                  ? "Sin cobro pendiente"
                  : "Cobro pendiente"}
          </strong>
          <small>
            {o.payment
              ? `Confirmado manualmente · ${date(o.payment.confirmed_at)}` +
                (o.payment.reference ? ` · Ref. ${o.payment.reference}` : "")
              : o.exchange
                ? "Importe cubierto por la devolución del ticket original."
                : o.status === "CANCELLED"
                  ? "El pedido se canceló antes de registrar un pago."
                  : "La tienda debe confirmar la recepción del pago."}
          </small>
          {o.payments?.map((p: any) => (
            <p key={p.id}>
              {labels[p.method]} · {money(p.amount)}
            </p>
          ))}
          {o.cash_received != null && (
            <p>
              Efectivo recibido {money(o.cash_received)} · Vuelto{" "}
              {money(
                o.cash_received -
                  (o.payments?.find((p: any) => p.method === "CASH")?.amount ??
                    o.total),
              )}
            </p>
          )}
        </div>
        {!o.payment &&
          ["CONFIRMED", "READY", "OUT_FOR_DELIVERY"].includes(o.status) && (
            <Button
              variant="secondary compact"
              onClick={() => setPayment(true)}
            >
              Registrar cobro
            </Button>
          )}
      </div>
      <div className="order-actions">
        {nextOrderStatuses(o.status, o.delivery_type).map((status) => (
          <Button
            key={status}
            variant={status === "CANCELLED" ? "danger" : "secondary"}
            disabled={status === "FULFILLED" && !o.payment}
            onClick={() => setTransition(status)}
          >
            {status === "CONFIRMED"
              ? "Aceptar y reservar"
              : status === "FULFILLED"
                ? "Confirmar entrega"
                : status === "CANCELLED"
                  ? "Cancelar pedido"
                  : labels[status]}
          </Button>
        ))}
        {o.status === "FULFILLED" && (
          <Button variant="secondary" onClick={() => printReceipt(o, store)}>
            <Printer size={16} />
            Imprimir comprobante
          </Button>
        )}
        {o.tracking_url && (
          <a
            className="button ghost"
            href={o.tracking_url}
            target="_blank"
            rel="noreferrer"
          >
            Seguimiento
            <ExternalLink size={15} />
          </a>
        )}
      </div>
      {o.cancellation_refund && (
        <p className="notice success">
          Reembolso registrado · {money(o.cancellation_refund.amount)} ·{" "}
          {labels[o.cancellation_refund.method]} ·{" "}
          {date(o.cancellation_refund.created_at)}
          {o.cancellation_refund.reference &&
            ` · Ref. ${o.cancellation_refund.reference}`}
          {o.cancellation_refund.note &&
            ` · Nota: ${o.cancellation_refund.note}`}
        </p>
      )}
      {o.status === "CANCELLED" &&
        o.payment?.amount > 0 &&
        !o.cancellation_refund && (
          <div className="notice">
            Hay un cobro que requiere devolución.{" "}
            {can(user, "finance") && (
              <Button
                variant="secondary compact"
                onClick={() => setRefund({ cancel: true })}
              >
                Registrar reembolso
              </Button>
            )}
          </div>
        )}
      {o.returns.length > 0 && (
        <>
          <h3 style={{ marginTop: 18 }}>Devoluciones</h3>
          {o.returns.map((r: any) => (
            <div className="return-row" key={r.id}>
              <span>
                {r.quantity} unid. · {r.reason} ·{" "}
                {r.restock ? "Repuesta" : "Sin reposición"}
                <small>
                  {r.replacement_id &&
                    "Cambio de variante · " + r.replacement_code + " · "}
                  {money(r.amount)} ·{" "}
                  {r.amount === 0
                    ? "Sin importe por reembolsar"
                    : r.refund_id
                      ? "Reembolso registrado" +
                        (r.refund_reference
                          ? ` · Ref. ${r.refund_reference}`
                          : "") +
                        (r.refund_note ? ` · Nota: ${r.refund_note}` : "")
                      : r.replacement_id
                        ? "Importe aplicado al cambio"
                        : "Reembolso pendiente"}
                </small>
              </span>
              {!r.replacement_id &&
                !r.refund_id &&
                r.amount > 0 &&
                can(user, "finance") && (
                  <Button
                    variant="secondary compact"
                    onClick={() => setRefund(r)}
                  >
                    Registrar reembolso
                  </Button>
                )}
            </div>
          ))}
        </>
      )}
      <h3 className="timeline-title">Historial del pedido</h3>
      <div className="timeline">
        {o.history.map((h: any) => (
          <div key={h.id}>
            <i />
            <strong>{labels[h.to_status]}</strong>
            <small>
              {date(h.created_at)} {h.reason && " · " + h.reason}
            </small>
          </div>
        ))}
      </div>
      {transition && (
        <OrderTransitionDialog
          order={o}
          status={transition}
          onClose={() => setTransition("")}
        />
      )}
      {payment && (
        <OrderPaymentDialog order={o} onClose={() => setPayment(false)} />
      )}
      {swap && (
        <ExchangeDialog
          orderId={id}
          item={swap}
          onClose={() => setSwap(null)}
        />
      )}
      {returnItem && (
        <ReturnDialog
          orderId={id}
          item={returnItem}
          onClose={() => setReturnItem(null)}
        />
      )}
      {refund && (
        <RefundDialog
          order={o}
          refund={refund}
          onClose={() => setRefund(null)}
        />
      )}
    </Modal>
  );
}
