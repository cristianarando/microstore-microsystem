import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { useApp } from "../../core/context";
import { date, money } from "../../core/format";
import { useData, useDebouncedValue, usePagedData } from "../../core/hooks";
import {
  Badge,
  Button,
  DataTable,
  Empty,
  ErrorBox,
  LoadMore,
  Loading,
  PageHeading,
  SearchBox,
} from "../../components";
import { pendingRefund } from "../../../shared/order-lifecycle";
import { OrderDetailModal } from "./OrderDetailModal";

export function OrdersPage({ salesOnly = false }: { salesOnly?: boolean }) {
  const { revision } = useApp(),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("ALL"),
    [selected, setSelected] = useState<string | null>(null),
    debounced = useDebouncedValue(search.trim());
  const params = new URLSearchParams();
  if (salesOnly) {
    params.set("status", "FULFILLED");
  } else {
    params.set("channel", "ONLINE");
    if (filter !== "ALL") params.set("status", filter);
  }
  if (debounced) params.set("q", debounced);
  const { data, error, loading, hasMore, loadingMore, loadMore } = usePagedData<any>(
    "/admin/orders?" + params.toString(),
    revision,
  );
  const { data: counts } = useData<Record<string, number>>(
    !salesOnly ? "/admin/orders/counts" : null,
    revision,
  );
  const items =
    data?.filter(
      (o) =>
        (salesOnly
          ? o.status === "FULFILLED"
          : o.channel === "ONLINE" &&
            (filter === "ALL" || o.status === filter)) &&
        (o.code + o.customer_name + o.customer_phone)
          .toLowerCase()
          .includes(search.toLowerCase()),
    ) ?? [];
  return (
    <>
      <PageHeading
        title={salesOnly ? "Ventas" : "Pedidos"}
        description={
          salesOnly
            ? "Ventas entregadas, comprobantes y devoluciones."
            : "De una solicitud a una entrega. Todo en un mismo lugar."
        }
      />
      {!salesOnly && (
        <div className="tabs">
          {[
            ["ALL", "Todos"],
            ["PENDING_CONFIRMATION", "Por confirmar"],
            ["CONFIRMED", "Confirmados"],
            ["READY", "Listos"],
            ["OUT_FOR_DELIVERY", "En reparto"],
            ["FULFILLED", "Entregados"],
            ["CANCELLED", "Cancelados"],
          ].map(([k, v]) => (
            <button
              key={k}
              className={filter === k ? "active" : ""}
              aria-pressed={filter === k}
              onClick={() => setFilter(k)}
            >
              {v}
              <span>{counts?.[k] ?? 0}</span>
            </button>
          ))}
        </div>
      )}
      <ErrorBox message={error} />
      <div className="panel">
        <div className="table-toolbar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Buscar por código, cliente o teléfono…"
          />
          <span className="muted">
            {items.length} {items.length === 1 ? "registro" : "registros"}
          </span>
        </div>
        {loading ? (
          <Loading />
        ) : items.length ? (
          <>
            <DataTable
              headers={[
                "Referencia",
                "Cliente",
                "Fecha",
                "Entrega",
                "Estado",
                "Cobro",
                "Total",
                "",
              ]}
            >
              {items.map((o) => (
                <tr key={o.id}>
                  <td>
                    <strong className="mono">{o.code}</strong>
                    <small>
                      {o.channel === "POS" ? "Venta presencial" : "Tienda online"}
                    </small>
                  </td>
                  <td>{o.customer_name || "Cliente ocasional"}</td>
                  <td>{date(o.created_at)}</td>
                  <td>
                    {o.channel === "POS"
                      ? "Mostrador"
                      : o.delivery_type === "PICKUP"
                        ? "Retiro"
                        : "Delivery"}
                  </td>
                  <td>
                    <Badge status={o.status} />
                  </td>
                  <td>
                    {pendingRefund(o, o.paid != null) > 0 ? (
                      <span className="low">Reembolso pendiente</span>
                    ) : o.exchange_credit > 0 ? (
                      <span>Cambio · {money(o.exchange_credit)} en crédito
                        {o.refunded_amount > 0 && <small>Dinero devuelto · {money(o.refunded_amount)}</small>}
                      </span>
                    ) : o.refunded_amount > 0 ? (
                      <span>
                        {o.refunded_amount === o.total
                          ? "Reembolsado"
                          : "Reembolso parcial"}
                      </span>
                    ) : o.status === "CANCELLED" && !o.paid ? (
                      <span className="muted">Sin cobro pendiente</span>
                    ) : o.applied_credit != null ? (
                      <span>{o.paid ? "Cambio con diferencia cobrada" : "Cambio compensado"}</span>
                    ) : o.paid != null ? (
                      <span className="visibility active">Confirmado</span>
                    ) : (
                      <span className="muted">Pendiente</span>
                    )}
                  </td>
                  <td className="numeric">{money(o.total)}</td>
                  <td>
                    <Button
                      variant="ghost compact"
                      onClick={() => setSelected(o.id)}
                    >
                      Ver detalle <ChevronRight size={15} />
                    </Button>
                  </td>
                </tr>
              ))}
            </DataTable>
            <LoadMore
              hasMore={hasMore}
              loading={loadingMore}
              onLoadMore={loadMore}
            />
          </>
        ) : (
          <Empty
            title={
              salesOnly
                ? "Aún no hay ventas entregadas"
                : "Tu bandeja está al día"
            }
            description={
              salesOnly
                ? "Completa una venta en el punto de venta para verla aquí."
                : "Las solicitudes de tu tienda online aparecerán aquí."
            }
          />
        )}
      </div>
      {selected && (
        <OrderDetailModal id={selected} onClose={() => setSelected(null)} />
      )}
    </>
  );
}
