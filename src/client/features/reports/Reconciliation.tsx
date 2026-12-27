import { useState } from "react";
import {
  Button,
  DataTable,
  ErrorBox,
  LoadMore,
  Loading,
} from "../../components";
import { useApp } from "../../core/context";
import { date, labels, money } from "../../core/format";
import { usePagedData } from "../../core/hooks";
import { OrderDetailModal } from "../orders";

export function Reconciliation({ start, end }: { start: string; end: string }) {
  const { revision } = useApp();
  const [expanded, setExpanded] = useState(false);
  const [selected, select] = useState("");
  const [operation, open] = useState("");
  const range = "/admin/reports?start=" + start + "&end=" + end;
  const shifts = usePagedData(
    expanded ? range + "&view=shifts" : null,
    revision,
  );
  const orders = usePagedData(
    expanded
      ? range +
          "&view=reconciliation" +
          (selected ? "&session=" + encodeURIComponent(selected) : "")
      : null,
    revision,
  );
  const shift = shifts.data?.find((s) => s.id === selected);
  return (
    <details
      className="panel"
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary>Conciliación de la sucursal</summary>
      <p>
        Operaciones creadas en las fechas elegidas con sus cobros y devoluciones
        hasta hoy. Al elegir un turno se muestran las ventas POS originadas en
        esa caja.
      </p>
      <ErrorBox message={shifts.error || orders.error} />
      <label>
        Turno de caja
        <select value={selected} onChange={(e) => select(e.target.value)}>
          <option value="">Todos los turnos y pedidos web</option>
          {shifts.data?.map((s) => (
            <option value={s.id} key={s.id}>
              {s.register_name} · {s.cashier} · {date(s.opened_at)}
            </option>
          ))}
        </select>
      </label>
      <LoadMore
        hasMore={shifts.hasMore}
        loading={shifts.loadingMore}
        onLoadMore={shifts.loadMore}
      />
      {shift && (
        <p role="status">
          Según movimientos · {money(shift.ledger)}.{" "}
          {!shift.closed_at
            ? "Turno abierto"
            : shift.expected !== shift.ledger ||
                shift.counted === null ||
                shift.difference !== shift.counted - shift.ledger
              ? "Revisar cierre incompleto o inconsistente"
              : "Contado " +
                money(shift.counted) +
                " · Diferencia " +
                money(shift.difference)}
        </p>
      )}
      {orders.loading && <Loading />}
      {orders.data?.length === 0 && !orders.error && (
        <p>Sin operaciones para esta selección.</p>
      )}
      {!!orders.data?.length && (
        <DataTable
          mobileCards
          headers={["Operación", "Venta y cobro", "Devolución", "Revisión"]}
        >
          {orders.data.map((o) => (
            <tr key={o.id}>
              <td data-label="Operación">
                <Button variant="secondary" onClick={() => open(o.id)}>
                  {o.code}
                </Button>
                <small>
                  {date(o.created_at)} · {labels[o.status]}
                </small>
                {!!o.reserved && <small>{o.reserved} uds. reservadas</small>}
              </td>
              <td data-label="Venta y cobro">
                Total {money(o.total)}
                <small>Cobrado {money(o.collected)}</small>
                <small>Crédito aplicado {money(o.applied_credit ?? 0)}</small>
              </td>
              <td data-label="Devolución">
                Dinero {money(o.refunded_amount)}
                <small>Crédito otorgado {money(o.exchange_credit)}</small>
              </td>
              <td data-label="Revisión">
                {o.sale_difference === null
                  ? "Sin entrega"
                  : o.sale_difference === 0
                    ? "Cobro conciliado"
                    : "Diferencia de venta " + money(o.sale_difference)}
                {o.refund_difference !== 0 && (
                  <small>
                    Saldo de devolución {money(o.refund_difference)}
                  </small>
                )}
                {o.unknown_costs > 0 && (
                  <small>Sin costo · {o.unknown_costs} líneas</small>
                )}
                {o.invalid_costs > 0 && (
                  <small>Revisar costo · {o.invalid_costs} líneas</small>
                )}
              </td>
            </tr>
          ))}
        </DataTable>
      )}
      <LoadMore
        hasMore={orders.hasMore}
        loading={orders.loadingMore}
        onLoadMore={orders.loadMore}
      />
      {operation && (
        <OrderDetailModal id={operation} onClose={() => open("")} />
      )}
    </details>
  );
}
