import { CheckCircle2 } from "lucide-react";
import { labels, money } from "../../core/format";
import { Button, Modal } from "../../components";

export function SaleReceipt({
  receipt,
  onClose,
  onView,
}: {
  receipt: {
    code: string;
    total: number;
    change: number;
    payments?: { method: string; amount: number }[];
  };
  onClose: () => void;
  onView: () => void;
}) {
  return (
    <Modal title="Venta registrada" onClose={onClose}>
      <div className="sale-success">
        <CheckCircle2 size={50} />
        <h2>¡Listo! Una venta más.</h2>
        <strong>{money(receipt.total)}</strong>
        <p>{receipt.code}</p>
        {receipt.payments?.map((p) => (
          <p key={p.method}>
            {labels[p.method]} · {money(p.amount)}
          </p>
        ))}
        {receipt.change > 0 && (
          <div className="notice">
            Vuelto: <strong>{money(receipt.change)}</strong>
          </div>
        )}
        <p>El cobro y la salida de inventario quedaron registrados.</p>
        <p className="info-note">
          COMPROBANTE COMERCIAL — NO VÁLIDO COMO FACTURA
        </p>
        <Button onClick={onView}>Ver comprobante</Button>
        <Button variant="secondary" onClick={onClose}>
          Nueva venta
        </Button>
      </div>
    </Modal>
  );
}
