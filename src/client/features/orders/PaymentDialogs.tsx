import { useApp } from "../../core/context";
import { command } from "../../core/api";
import { fstr } from "../../core/hooks";
import { Form, Modal } from "../../components";
import { PaymentFields } from "./PaymentFields";

type PaymentOrder = {
  id: string;
  total: number;
  payment?: { method: string } | null;
};
export type RefundRequest =
  | { cancel: true }
  | { cancel?: false; id: string; amount: number };

export function OrderPaymentDialog({
  order,
  onClose,
}: {
  order: PaymentOrder;
  onClose: () => void;
}) {
  const { refresh } = useApp();

  return (
    <Modal title="Registrar cobro manual" onClose={onClose}>
      <Form
        submit="Confirmar cobro recibido"
        onCancel={onClose}
        onDone={() => {
          onClose();
          refresh();
        }}
        onSubmit={(f) =>
          command("/admin/orders/" + order.id + "/payments", {
            method: fstr(f, "method"),
            reference: fstr(f, "reference"),
            verified: true,
          })
        }
      >
        <PaymentFields total={order.total} />
      </Form>
    </Modal>
  );
}

export function RefundDialog({
  order,
  refund,
  onClose,
}: {
  order: PaymentOrder;
  refund: RefundRequest;
  onClose: () => void;
}) {
  const { refresh } = useApp();

  return (
    <Modal title="Registrar dinero devuelto" onClose={onClose}>
      <Form
        submit="Confirmar reembolso manual"
        onCancel={onClose}
        onDone={() => {
          onClose();
          refresh();
        }}
        onSubmit={(f) =>
          command(
            refund.cancel
              ? "/admin/orders/" + order.id + "/refund"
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
          total={refund.cancel ? order.total : refund.amount}
          originalMethod={order.payment?.method}
          refund
        />
      </Form>
    </Modal>
  );
}
