import { useApp } from "../../core/context";
import { command } from "../../core/api";
import { fstr } from "../../core/hooks";
import { Field, Form, Modal } from "../../components";
import type { ReturnLine } from "./return-line";

export function ReturnDialog({
  orderId,
  item,
  onClose,
}: {
  orderId: string;
  item: ReturnLine;
  onClose: () => void;
}) {
  const { refresh } = useApp();

  return (
    <Modal title="Registrar devolución" onClose={onClose}>
      <Form
        submit="Registrar devolución"
        onCancel={onClose}
        onDone={() => {
          onClose();
          refresh();
        }}
        onSubmit={(f) =>
          command("/admin/orders/" + orderId + "/returns", {
            item_id: item.id,
            quantity: Number(f.get("quantity")),
            restock: f.get("restock") === "on",
            reason: fstr(f, "reason"),
          })
        }
      >
        <p>
          {item.name} · {item.attributes} · {item.sku} ·{" "}
          {item.quantity - item.returned} unid. disponibles para devolver.
        </p>
        <Field label="Cantidad">
          <input
            name="quantity"
            type="number"
            min="1"
            max={item.quantity - item.returned}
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
  );
}
