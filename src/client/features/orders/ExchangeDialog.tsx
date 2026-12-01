import { useState } from "react";
import { useApp } from "../../core/context";
import { command } from "../../core/api";
import { money } from "../../core/format";
import { fstr, useData } from "../../core/hooks";
import { Field, Form, Modal } from "../../components";
import { PaymentFields } from "./PaymentFields";
import { partialRefund } from "../../../shared/returns";
import type { ReturnLine } from "./return-line";

export function ExchangeDialog({
  orderId,
  item,
  onClose,
}: {
  orderId: string;
  item: ReturnLine;
  onClose: () => void;
}) {
  const { refresh, revision } = useApp();
  const [replacement, setReplacement] = useState("");
  const [swapQty, setSwapQty] = useState(1);
  const { data: offers } = useData<
    {
      id: string;
      price: number;
      name: string;
      sku: string;
      available: number;
      active: number;
    }[]
  >("/admin/products", revision);
  const offer = offers?.find((candidate) => candidate.id === replacement);
  const difference =
    (offer?.price ?? 0) * swapQty -
    partialRefund(
      item.quantity * item.unit_price - item.line_discount,
      item.quantity,
      item.returned,
      Math.trunc(swapQty),
    );
  return (
    <Modal title="Cambiar variante" onClose={onClose}>
      <Form
        submit="Registrar cambio"
        onDone={() => {
          onClose();
          refresh();
        }}
        onCancel={onClose}
        onSubmit={(f) => {
          if (!offer) throw new Error("Selecciona la nueva variante.");
          return command("/admin/orders/" + orderId + "/returns", {
            item_id: item.id,
            quantity: swapQty,
            restock: f.has("restock"),
            reason: fstr(f, "reason"),
            exchange: {
              variant_id: replacement,
              expected_price: offer.price,
              expected_difference: difference,
              method: fstr(f, "method") || "CASH",
              reference: fstr(f, "reference"),
              note: fstr(f, "note"),
              verified: true,
            },
          });
        }}
      >
        <p>
          {item.name} · {item.sku}
        </p>
        <Field label="Cantidad a cambiar">
          <input
            type="number"
            min="1"
            max={item.quantity - item.returned}
            required
            value={swapQty || ""}
            onChange={(e) => setSwapQty(Number(e.target.value))}
          />
        </Field>
        <Field label="Nueva variante">
          <select
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
            required
          >
            <option value="">Selecciona una variante</option>
            {offers
              ?.filter(
                (p) =>
                  p.id !== item.variant_id &&
                  p.available >= swapQty &&
                  p.active,
              )
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.sku} · {money(p.price)}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Motivo del cambio">
          <input name="reason" minLength={3} required />
        </Field>
        <label>
          <input type="checkbox" name="restock" defaultChecked />
          Reponer artículo devuelto
        </label>
        {offer &&
          (difference === 0 ? (
            <p>Cambio sin diferencia de precio</p>
          ) : (
            <>
              <p>
                {difference > 0
                  ? "Diferencia a cobrar"
                  : "Diferencia a devolver"}
              </p>
              <PaymentFields
                refund={difference < 0}
                total={Math.abs(difference)}
              />
            </>
          ))}
      </Form>
    </Modal>
  );
}
