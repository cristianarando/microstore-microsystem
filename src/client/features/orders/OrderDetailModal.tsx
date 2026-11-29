import { useState } from "react";
import { ExternalLink, Printer, Wallet } from "lucide-react";
import { can, useApp } from "../../core/context";
import { command } from "../../core/api";
import { date, labels, money } from "../../core/format";
import { fstr, useAction, useData } from "../../core/hooks";
import {
  Badge,
  Button,
  DataTable,
  ErrorBox,
  Field,
  Form,
  Loading,
  Modal,
} from "../../components";
import { PaymentFields, printReceipt } from "./PaymentFields";
import { nextOrderStatuses, returnsFromDelivery } from "../../../shared/order-lifecycle";

export function OrderDetailModal({
  id,
  onClose,
}: {
  id: string;
  onClose: () => void;
}) {
  const { revision, refresh, user, store } = useApp(),
    { data: o, error } = useData("/admin/orders/" + id, revision),
    action = useAction(),
    [transition, setTransition] = useState(""),
    [payment, setPayment] = useState(false),
    [returnItem, setReturnItem] = useState<any>(null),
    [refund, setRefund] = useState<any>(null);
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
              ? "Cobro confirmado · " + labels[o.payment.method]
              : o.status === "CANCELLED"
                ? "Sin cobro pendiente"
                : "Cobro pendiente"}
          </strong>
          <small>
            {o.payment
              ? `Confirmado manualmente · ${date(o.payment.confirmed_at)}` +
                (o.payment.reference ? ` · Ref. ${o.payment.reference}` : "")
              : o.status === "CANCELLED"
                ? "El pedido se canceló antes de registrar un pago."
                : "La tienda debe confirmar la recepción del pago."}
          </small>
          {o.cash_received != null && (
            <p>
              Efectivo recibido {money(o.cash_received)} · Vuelto{" "}
              {money(o.cash_received - o.total)}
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
            busy={action.busy}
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
          {o.cancellation_refund.note && ` · Nota: ${o.cancellation_refund.note}`}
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
                  {money(r.amount)} ·{" "}
                  {r.amount === 0
                    ? "Sin importe por reembolsar"
                    : r.refund_id
                      ? "Reembolso registrado" +
                        (r.refund_reference ? ` · Ref. ${r.refund_reference}` : "") +
                        (r.refund_note ? ` · Nota: ${r.refund_note}` : "")
                      : "Reembolso pendiente"}
                </small>
              </span>
              {!r.refund_id && r.amount > 0 && can(user, "finance") && (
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
      <ErrorBox message={action.error} />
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
        <Modal
          title={
            transition === "CONFIRMED"
              ? "Aceptar y reservar stock"
              : transition === "CANCELLED"
                ? "Cancelar pedido"
                : labels[transition]
          }
          onClose={() => setTransition("")}
        >
          <Form
            submit="Confirmar cambio"
            onCancel={() => setTransition("")}
            onDone={() => {
              setTransition("");
              refresh();
            }}
            onSubmit={(f) =>
              command("/admin/orders/" + id + "/transition", {
                status: transition,
                version: o.version,
                reason: fstr(f, "reason"),
                ...(returnsFromDelivery(o.status, transition)
                  ? { stock_returned: f.has("stock_returned") }
                  : {}),
              })
            }
          >
            <p className="notice">
              {transition === "CONFIRMED"
                ? "Se reservarán todas las variantes de este pedido."
                : transition === "FULFILLED"
                  ? "Confirma que el cliente recibió sus productos. Se descontarán las unidades reservadas."
                  : transition === "CANCELLED" &&
                      o.status !== "PENDING_CONFIRMATION"
                    ? "Al cancelar se liberarán las unidades reservadas." +
                      (o.payment?.amount > 0
                        ? " Registra por separado la devolución del dinero."
                        : "")
                    : "El cambio quedará registrado en el historial."}
            </p>
            {returnsFromDelivery(o.status, transition) && (
              <label className="checkbox">
                <input type="checkbox" name="stock_returned" required />
                Confirmo que todos los productos del reparto están de vuelta en la
                tienda.
              </label>
            )}
            <Field
              label={
                transition === "CANCELLED"
                  ? "Motivo obligatorio"
                  : "Nota (opcional)"
              }
            >
              <textarea name="reason" required={transition === "CANCELLED"} />
            </Field>
          </Form>
        </Modal>
      )}
      {payment && (
        <Modal title="Registrar cobro manual" onClose={() => setPayment(false)}>
          <Form
            submit="Confirmar cobro recibido"
            onCancel={() => setPayment(false)}
            onDone={() => {
              setPayment(false);
              refresh();
            }}
            onSubmit={(f) =>
              command("/admin/orders/" + id + "/payments", {
                method: fstr(f, "method"),
                reference: fstr(f, "reference"),
                verified: true,
              })
            }
          >
            <PaymentFields total={o.total} />
          </Form>
        </Modal>
      )}
      {returnItem && (
        <Modal title="Registrar devolución" onClose={() => setReturnItem(null)}>
          <Form
            submit="Registrar devolución"
            onCancel={() => setReturnItem(null)}
            onDone={() => {
              setReturnItem(null);
              refresh();
            }}
            onSubmit={(f) =>
              command("/admin/orders/" + id + "/returns", {
                item_id: returnItem.id,
                quantity: Number(f.get("quantity")),
                restock: f.get("restock") === "on",
                reason: fstr(f, "reason"),
              })
            }
          >
            <p>
              {returnItem.name} · {returnItem.attributes} · {returnItem.sku} ·{" "}
              {returnItem.quantity - returnItem.returned} unid. disponibles para
              devolver.
            </p>
            <Field label="Cantidad">
              <input
                name="quantity"
                type="number"
                min="1"
                max={returnItem.quantity - returnItem.returned}
                defaultValue={1}
                required
              />
            </Field>
            <Field label="Motivo">
              <textarea name="reason" minLength={3} required />
            </Field>
            <label className="checkbox">
              <input name="restock" type="checkbox" defaultChecked />
              Producto apto para venta: reponer inventario
            </label>
            <p className="info-note">
              Esta acción registra la devolución. El reembolso se registra por
              separado.
            </p>
          </Form>
        </Modal>
      )}
      {refund && (
        <Modal
          title="Registrar dinero devuelto"
          onClose={() => setRefund(null)}
        >
          <Form
            submit="Confirmar reembolso manual"
            onCancel={() => setRefund(null)}
            onDone={() => {
              setRefund(null);
              refresh();
            }}
            onSubmit={(f) =>
              command(
                refund.cancel
                  ? "/admin/orders/" + id + "/refund"
                  : "/admin/returns/" + refund.id + "/refund",
                {
                  method: fstr(f, "method"),
                  verified: true,
                  reference: fstr(f, "reference"),
                  note: fstr(f, "note"),
                },
              )
            }
          >
            <PaymentFields
              total={refund.cancel ? o.total : refund.amount}
              originalMethod={o.payment?.method}
              refund
            />
          </Form>
        </Modal>
      )}
    </Modal>
  );
}
