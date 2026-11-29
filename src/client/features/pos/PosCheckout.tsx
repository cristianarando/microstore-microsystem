import { useState } from "react";
import { can, useApp } from "../../core/context";
import {
  type ApiError,
  isDefinitiveRejection,
} from "../../core/api";
import { money, toCents } from "../../core/format";
import { Button, ErrorBox, Field, Modal, MoneyInput } from "../../components";
import { basket, type CartItem } from "../storefront/CartLines";
import type { RegisterReview } from "./sale-review";

export type PosPayload = {
  session_id: string;
  items: ReturnType<typeof basket>;
  method: string;
  received: number;
  discount: number;
  verified: boolean;
  reference: string;
};

export function PosCheckout({
  items,
  total,
  review,
  onConflict,
  restored,
  onClose,
  onSend,
}: {
  review: Pick<RegisterReview, "session_id" | "methods">;
  restored: PosPayload | null;
  onConflict: (error: ApiError) => void;
  items: CartItem[];
  total: number;
  onClose: () => void;
  onSend: (payload: PosPayload) => Promise<void>;
}) {
  const { user } = useApp(),
    store = review.methods,
    [method, setMethod] = useState(
      () =>
        restored?.method ??
        (store?.payment_cash !== 0
          ? "CASH"
          : store?.payment_qr !== 0
            ? "BANK_QR"
            : "BANK_TRANSFER"),
    ),
    [received, setReceived] = useState(
      restored ? String(restored.received / 100) : "",
    ),
    [discount, setDiscount] = useState(String((restored?.discount ?? 0) / 100)),
    [error, setError] = useState(""),
    locked = restored,
    [verified, setVerified] = useState(restored?.verified ?? false),
    [busy, setBusy] = useState(false);
  let disc = 0,
    cash = 0,
    discInvalid = false,
    cashInvalid = false;
  try {
    disc = toCents(discount || "0");
  } catch {
    discInvalid = true;
  }
  try {
    cash = toCents(received || "0");
  } catch {
    cashInvalid = true;
  }
  const inputError = discInvalid
    ? "Ingresa un descuento válido."
    : method === "CASH" && cashInvalid
      ? "Ingresa un efectivo recibido válido."
      : "";
  const net = locked
    ? locked.items.reduce((sum, i) => sum + i.quantity * i.expected_price, 0) -
      locked.discount
    : total - disc;
  const flags = {
    CASH: "payment_cash",
    BANK_QR: "payment_qr",
    BANK_TRANSFER: "payment_transfer",
  } as const;
  return (
    <Modal
      title="Cobrar y finalizar"
      onClose={onClose}
      dismissible={!busy && !locked}
    >
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || (!locked && (!store || (method !== "CASH" && !verified))))
            return;
          setBusy(true);
          setError("");
          try {
            const f = new FormData(e.currentTarget);
            const payload = locked ?? {
              session_id: review.session_id,
              items: basket(items),
              method,
              received: method === "CASH" ? toCents(received || "0") : 0,
              discount: toCents(discount || "0"),
              verified: method !== "CASH" && verified,
              reference: String(f.get("reference") ?? ""),
            };
            await onSend(payload);
          } catch (err) {
            if (isDefinitiveRejection(err)) {
              onConflict(err);
            } else {
              setError((err as Error).message);
            }
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="payment-amount">{money(net)}</div>
        {locked && !busy && (
          <p role="status" className="notice">
            Falta confirmar si se registró la venta. Al recuperar la conexión,
            pulsa Verificar cobro. Si ya se guardó, verás el comprobante
            original. Si quedó sin registrar, se completará una sola vez. No
            vuelvas a pedir el pago.
          </p>
        )}
        <fieldset className="payment-fields" disabled={busy || !!locked}>
          <legend className="sr-only">Datos del cobro</legend>
          <div className="payment-methods">
            {(
              [
                ["CASH", "Efectivo"],
                ["BANK_QR", "QR bancario"],
                ["BANK_TRANSFER", "Transferencia"],
              ] as const
            )
              .filter(([key]) => store[flags[key]] !== 0)
              .map(([k, v]) => (
                <button
                  type="button"
                  key={k}
                  className={method === k ? "active" : ""}
                  aria-pressed={method === k}
                  onClick={() => {
                    setMethod(k);
                    setVerified(false);
                  }}
                >
                  {v}
                </button>
              ))}
          </div>
          {can(user, "finance") && (
            <Field label="Descuento autorizado (Bs)">
              <MoneyInput
                name="discount"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
              />
            </Field>
          )}
          {method === "CASH" ? (
            <>
              <Field label="Efectivo recibido">
                <MoneyInput
                  name="received"
                  value={received}
                  onChange={(e) => setReceived(e.target.value)}
                  autoFocus
                />
              </Field>
              <div className="change-row">
                <span>{cash >= net ? "Vuelto" : "Falta recibir"}</span>
                <strong>{money(Math.abs(cash - net))}</strong>
              </div>
            </>
          ) : (
            <>
              <p className="notice">
                Verifica el abono en tu banca antes de finalizar. Elegir este
                método no confirma el pago.
              </p>
              <Field label="Referencia bancaria (opcional)">
                <input
                  key={method}
                  name="reference"
                  defaultValue={restored?.reference ?? ""}
                  maxLength={100}
                />
              </Field>
              <label className="checkbox">
                <input
                  type="checkbox"
                  name="verified"
                  checked={verified}
                  onChange={(e) => setVerified(e.target.checked)}
                  required
                />
                Verifiqué manualmente que el dinero fue recibido.
              </label>
            </>
          )}
        </fieldset>
        <ErrorBox message={error || inputError} />
        <Button
          type="submit"
          busy={busy}
          disabled={
            !navigator.onLine ||
            (!locked &&
              (discInvalid ||
                net < 0 ||
                (method === "CASH"
                  ? !received || cashInvalid || cash < net
                  : !verified)))
          }
        >
          {locked && !busy ? "Verificar cobro" : "Cobrar y finalizar"}
        </Button>
      </form>
    </Modal>
  );
}
