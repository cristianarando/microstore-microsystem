import { useState } from "react";
import { can, useApp } from "../../core/context";
import { type ApiError, isDefinitiveRejection } from "../../core/api";
import { money, toCents, date } from "../../core/format";
import { Button, ErrorBox, Field, Modal, MoneyInput } from "../../components";
import { basket, type CartItem } from "../checkout/cart";
import type { RegisterReview } from "../checkout/sale-review";

export type PosPayload = {
  held_id?: string;
  customer_id?: string;
  payments?: { method: string; amount: number; verified: boolean }[];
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
  pendingSince,
  lookup,
  onClose,
  onSend,
}: {
  review: Pick<RegisterReview, "session_id" | "methods">;
  restored: PosPayload | null;
  pendingSince?: string;
  lookup: { recorded: boolean; code?: string } | null;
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
        (restored?.payments ? "MIXED" : restored?.method) ??
        (store?.payment_cash !== 0
          ? "CASH"
          : store?.payment_qr !== 0
            ? "BANK_QR"
            : "BANK_TRANSFER"),
    ),
    [parts, setParts] = useState<Record<string, string>>(() =>
      Object.fromEntries(
        (restored?.payments ?? []).map((p) => [
          p.method,
          String(p.amount / 100),
        ]),
      ),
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
  let split: NonNullable<PosPayload["payments"]> = [];
  let splitError = "";
  if (method === "MIXED") {
    try {
      split = Object.entries(parts)
        .filter(([, v]) => v.trim())
        .map(([method, value]) => ({
          method,
          amount: toCents(value),
          verified: method === "CASH" || verified,
        }))
        .filter((p) => p.amount > 0);
      if (
        split.length < 2 ||
        split.reduce((sum, p) => sum + p.amount, 0) !== net
      )
        splitError = "Distribuye el total entre al menos dos medios.";
    } catch {
      splitError = "Revisa los importes por medio.";
    }
  }
  const cashDue =
    method === "MIXED"
      ? (split.find((p) => p.method === "CASH")?.amount ?? 0)
      : method === "CASH"
        ? net
        : 0;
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
              method: method === "MIXED" ? split[0].method : method,
              ...(method === "MIXED"
                ? {
                    payments: split.map((p) => ({
                      ...p,
                      ...(p.method !== "CASH" && f.get("reference_" + p.method)
                        ? { reference: String(f.get("reference_" + p.method)) }
                        : {}),
                    })),
                  }
                : {}),
              received:
                method === "CASH" || cashDue > 0 ? toCents(received || "0") : 0,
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
            {pendingSince && (
              <strong>
                Intento del {date(pendingSince)} · {money(net)}.{" "}
              </strong>
            )}
            {lookup?.recorded ? (
              <>
                Falta confirmar el comprobante en este dispositivo. La venta{" "}
                {lookup.code} ya está registrada. Pulsa Verificar cobro para
                recuperarla.
              </>
            ) : (
              <>
                Falta confirmar si se registró la venta.{" "}
                {lookup && "La última consulta no encontró el comprobante. "}Al
                recuperar la conexión, pulsa Verificar cobro. Se usará la
                operación original para completar la venta una sola vez.
              </>
            )}{" "}
            No vuelvas a pedir el pago.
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
            {Object.values(store).filter(Boolean).length > 1 && (
              <button
                type="button"
                aria-pressed={method === "MIXED"}
                onClick={() => {
                  setMethod("MIXED");
                  setVerified(false);
                }}
              >
                Pago combinado
              </button>
            )}
          </div>
          {method === "MIXED" &&
            Object.entries({
              CASH: "Efectivo",
              BANK_QR: "QR",
              BANK_TRANSFER: "Transferencia",
            })
              .filter(([key]) => store[flags[key as keyof typeof flags]])
              .map(([key, label]) => (
                <Field key={key} label={label + " (Bs)"}>
                  <MoneyInput
                    required={false}
                    name={"split_" + key}
                    value={parts[key] ?? ""}
                    onChange={(e) =>
                      setParts({ ...parts, [key]: e.target.value })
                    }
                  />
                </Field>
              ))}
          {can(user, "finance") && (
            <Field label="Descuento autorizado (Bs)">
              <MoneyInput
                name="discount"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
              />
            </Field>
          )}
          {(method === "CASH" || cashDue > 0) && (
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
                <span>{cash >= cashDue ? "Vuelto" : "Falta recibir"}</span>
                <strong>{money(Math.abs(cash - cashDue))}</strong>
              </div>
            </>
          )}
          {method !== "CASH" && (
            <>
              <p className="notice">
                Verifica el abono en tu banca antes de finalizar. Elegir este
                método no confirma el pago.
              </p>
              {method === "MIXED" ? (
                split
                  .filter((p) => p.method !== "CASH")
                  .map((p) => (
                    <Field
                      key={p.method}
                      label={
                        "Referencia " +
                        (p.method === "BANK_QR" ? "QR" : "transferencia") +
                        " (opcional)"
                      }
                    >
                      <input name={"reference_" + p.method} maxLength={100} />
                    </Field>
                  ))
              ) : (
                <Field label="Referencia bancaria (opcional)">
                  <input
                    key={method}
                    name="reference"
                    defaultValue={restored?.reference ?? ""}
                    maxLength={100}
                  />
                </Field>
              )}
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
        <ErrorBox message={error || inputError || splitError} />
        <Button
          type="submit"
          busy={busy}
          disabled={
            !navigator.onLine ||
            (!locked &&
              (discInvalid ||
                !!splitError ||
                (cashDue > 0 && (cashInvalid || cash < cashDue)) ||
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
