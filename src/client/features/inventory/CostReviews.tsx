import { useState } from "react";
import {
  Button,
  ErrorBox,
  Field,
  Form,
  LoadMore,
  Loading,
  Modal,
} from "../../components";
import { command } from "../../core/api";
import { useApp } from "../../core/context";
import { labels, toCents } from "../../core/format";
import { fstr, usePagedData } from "../../core/hooks";

type Review = {
  id: string;
  kind: string;
  original: number;
  sku: string;
  quantity: number;
  reference: string | null;
};

export function CostReviews() {
  const { refresh, revision } = useApp();
  const [expanded, setExpanded] = useState(false);
  const [row, choose] = useState<Review | null>(null);
  const endpoint = "/admin/inventory/cost-reviews";
  const list = usePagedData<Review>(expanded ? endpoint : null, revision);
  return (
    <details
      className="panel"
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary>Conciliar costos históricos de esta sucursal</summary>
      <p>
        Revisa cada costo fraccionario con la factura o el kardex y guarda un
        respaldo antes de confirmar. Los traslados se revisan en destino.
      </p>
      <ErrorBox message={list.error} />
      {list.loading && <Loading />}
      {list.data?.length === 0 && !list.error && (
        <p>Sin costos fraccionarios pendientes.</p>
      )}
      {list.data?.map((item) => (
        <p key={item.id}>
          <strong>{item.sku}</strong> · {labels[item.kind]} {item.reference} ·{" "}
          {item.quantity} uds. · {item.original} centavos por unidad{" "}
          <Button variant="secondary" onClick={() => choose(item)}>
            Revisar costo
          </Button>
        </p>
      ))}
      <LoadMore
        hasMore={list.hasMore}
        loading={list.loadingMore}
        onLoadMore={list.loadMore}
      />
      {row && (
        <Modal title={"Conciliar · " + row.sku} onClose={() => choose(null)}>
          <p>
            {labels[row.kind]} {row.reference} · {row.quantity} uds. ·{" "}
            {row.original} centavos por unidad
          </p>
          <p className="info-note">
            Quedará un asiento permanente en el kardex con tu usuario y motivo.{" "}
            {row.kind === "COST_STOCK"
              ? "Cambia el costo medio actual, sin variar las existencias."
              : row.kind === "COST_SALE"
                ? "Se aplicará a los márgenes y a futuras reposiciones por devolución. La venta original se conserva."
                : "Se utilizará al recibir el traslado. Si ya se recibió, revisa también el saldo actual."}
          </p>
          <Form
            submit="Confirmar conciliación"
            onCancel={() => choose(null)}
            onDone={() => {
              choose(null);
              refresh();
            }}
            onSubmit={(f) =>
              command(endpoint, {
                id: row.id,
                quantity: row.quantity,
                expected: row.original,
                cost: toCents(f.get("cost")),
                reason: fstr(f, "reason"),
              })
            }
          >
            <Field label="Costo unitario verificado (Bs)">
              <input
                type="number"
                name="cost"
                min="0"
                max="1000000"
                step="0.01"
                required
              />
            </Field>
            <Field label="Motivo y documento de respaldo">
              <textarea name="reason" minLength={8} maxLength={400} required />
            </Field>
          </Form>
        </Modal>
      )}
    </details>
  );
}
