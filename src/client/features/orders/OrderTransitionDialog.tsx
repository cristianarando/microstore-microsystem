import { useApp } from "../../core/context";
import { command } from "../../core/api";
import { labels } from "../../core/format";
import { fstr } from "../../core/hooks";
import { Field, Form, Modal } from "../../components";
import { returnsFromDelivery } from "../../../shared/order-lifecycle";

export function OrderTransitionDialog({
  order,
  status,
  onClose,
}: {
  order: {
    id: string;
    version: number;
    status: string;
    payment?: { amount: number } | null;
  };
  status: string;
  onClose: () => void;
}) {
  const { refresh } = useApp();

  return (
    <Modal
      title={
        status === "CONFIRMED"
          ? "Aceptar y reservar stock"
          : status === "CANCELLED"
            ? "Cancelar pedido"
            : labels[status]
      }
      onClose={onClose}
    >
      <Form
        submit="Confirmar cambio"
        onCancel={onClose}
        onDone={() => {
          onClose();
          refresh();
        }}
        onSubmit={(f) =>
          command("/admin/orders/" + order.id + "/transition", {
            status,
            version: order.version,
            reason: fstr(f, "reason"),
            ...(returnsFromDelivery(order.status, status)
              ? { stock_returned: f.has("stock_returned") }
              : {}),
          })
        }
      >
        <p className="notice">
          {status === "CONFIRMED"
            ? "Se reservarán todas las variantes de este pedido."
            : status === "FULFILLED"
              ? "Confirma que el cliente recibió sus productos. Se descontarán las unidades reservadas."
              : status === "CANCELLED" &&
                  order.status !== "PENDING_CONFIRMATION"
                ? "Al cancelar se liberarán las unidades reservadas." +
                  ((order.payment?.amount ?? 0) > 0
                    ? " Registra por separado la devolución del dinero."
                    : "")
                : "El cambio quedará registrado en el historial."}
        </p>
        {returnsFromDelivery(order.status, status) && (
          <label className="checkbox">
            <input type="checkbox" name="stock_returned" required />
            Confirmo que todos los productos del reparto están de vuelta en la
            tienda.
          </label>
        )}
        <Field
          label={
            status === "CANCELLED" ? "Motivo obligatorio" : "Nota (opcional)"
          }
        >
          <textarea name="reason" required={status === "CANCELLED"} />
        </Field>
      </Form>
    </Modal>
  );
}
