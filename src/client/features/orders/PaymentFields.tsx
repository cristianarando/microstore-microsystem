import { Banknote, Landmark, QrCode } from "lucide-react";
import { useApp } from "../../core/context";
import { date, labels, money } from "../../core/format";
import { ChoiceCards, Field, type ChoiceOption } from "../../components";

export function PaymentFields({
  total,
  refund = false,
  originalMethod,
}: {
  total: number;
  refund?: boolean;
  originalMethod?: string;
}) {
  const { store } = useApp();
  const methodOptions: ChoiceOption[] = [];
  if (refund || store?.payment_cash !== 0)
    methodOptions.push({
      value: "CASH",
      label: "Efectivo",
      icon: <Banknote size={17} />,
    });
  if (refund || store?.payment_transfer !== 0)
    methodOptions.push({
      value: "BANK_TRANSFER",
      label: "Transferencia",
      icon: <Landmark size={17} />,
    });
  if (refund || store?.payment_qr !== 0)
    methodOptions.push({
      value: "BANK_QR",
      label: "QR bancario",
      icon: <QrCode size={17} />,
    });
  const initialMethod =
    refund &&
    originalMethod &&
    methodOptions.some((o) => o.value === originalMethod)
      ? originalMethod
      : methodOptions[0]?.value;

  return (
    <>
      <p className="payment-amount">{money(total)}</p>
      <ChoiceCards
        label="Método"
        name="method"
        defaultValue={initialMethod}
        options={methodOptions}
      />
      <Field
        label={
          refund
            ? "Referencia del reembolso (opcional)"
            : "Referencia bancaria (opcional)"
        }
      >
        <input name="reference" maxLength={100} />
      </Field>
      {refund && (
        <Field label="Nota del reembolso (opcional)">
          <textarea name="note" maxLength={500} />
        </Field>
      )}
      <label className="checkbox notice">
        <input type="checkbox" required />
        {refund
          ? "Confirmo que devolví el dinero al cliente."
          : "Confirmo que recibí el efectivo o verifiqué el abono en mi banca."}
      </label>
      <p className="muted">
        No hay verificación automática ni procesamiento de pagos.
      </p>
    </>
  );
}

export function printReceipt(o: any, store?: any) {
  const existing = document.getElementById("print-receipt");
  existing?.remove();
  const node = document.createElement("div");
  node.id = "print-receipt";
  node.hidden = true;
  const add = (tag: string, text: string) => {
    const el = document.createElement(tag);
    el.textContent = text;
    node.appendChild(el);
  };
  if (store?.name) add("h2", store.name);
  if (o.branch_name) add("p", o.branch_name);
  if (o.branch_address || store?.address)
    add("p", o.branch_address ?? store.address);
  add("h2", "COMPROBANTE COMERCIAL");
  add("strong", "NO VÁLIDO COMO FACTURA");
  add("p", o.code + " · " + date(o.created_at));
  o.items.forEach((i: any) =>
    add(
      "p",
      `${i.quantity} × ${i.name} (${i.attributes}) — ${money(i.quantity * i.unit_price - i.line_discount)}`,
    ),
  );
  if (o.delivery_type === "DELIVERY")
    add("p", "Delivery: " + money(o.delivery_fee));
  if (o.discount > 0) add("p", "Descuento: " + money(o.discount));
  add("h3", "Total: " + money(o.total));
  if (o.exchange)
    add(
      "p",
      "Crédito por cambio del ticket " +
        o.exchange.original_code +
        " · " +
        money(o.exchange.credit),
    );
  for (const p of o.payments ?? (o.payment ? [o.payment] : []))
    add("p", labels[p.method] + " · " + money(p.amount));
  if (o.cash_received != null) {
    add("p", "Efectivo recibido: " + money(o.cash_received));
    add(
      "p",
      "Vuelto: " +
        money(
          o.cash_received -
            (o.payments?.find((p: any) => p.method === "CASH")?.amount ??
              o.total),
        ),
    );
  }
  add("p", "Gracias por tu compra.");
  document.body.appendChild(node);
  window.addEventListener("afterprint", () => node.remove(), { once: true });
  window.print();
}
