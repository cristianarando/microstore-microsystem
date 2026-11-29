import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { money } from "../../core/format";
import { useApp } from "../../core/context";
import { useDebouncedValue, usePagedData } from "../../core/hooks";
import {
  Badge,
  Button,
  DataTable,
  Empty,
  ErrorBox,
  Loading,
  LoadMore,
  Modal,
  PageHeading,
  SearchBox,
} from "../../components";

export function CustomersPage() {
  const { revision } = useApp(),
    [search, setSearch] = useState(""),
    debounced = useDebouncedValue(search.trim()),
    { data, error, hasMore, loadingMore, loadMore } = usePagedData<any>(
      "/admin/customers" + (debounced ? "?q=" + encodeURIComponent(debounced) : ""),
      revision,
    ),
    [selected, setSelected] = useState<any>(null),
    {
      data: orders,
      error: historyError,
      loading,
      hasMore: hasMoreOrders,
      loadingMore: loadingMoreOrders,
      loadMore: loadMoreOrders,
    } = usePagedData<any>(
      selected
        ? "/admin/customers/" + encodeURIComponent(selected.id) + "/orders"
        : null,
      revision,
    );
  const items =
    data?.filter((c) =>
      (c.name + c.phone).toLowerCase().includes(search.toLowerCase()),
    ) ?? [];
  return (
    <>
      <PageHeading
        title="Clientes"
        description="Las personas que compran en tu comercio. Datos mínimos, relaciones más claras."
      />
      <ErrorBox message={error} />
      <div className="panel">
        <div className="table-toolbar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Buscar por nombre o teléfono…"
          />
        </div>
        {items.length ? (
          <>
            <DataTable
              headers={[
                "Cliente",
                "Teléfono",
                "Pedidos",
                "Ventas entregadas",
                "",
              ]}
            >
              {items.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="product-cell">
                      <span className="avatar">
                        {c.name.slice(0, 2).toUpperCase()}
                      </span>
                      <strong>{c.name}</strong>
                    </div>
                  </td>
                  <td>{c.phone}</td>
                  <td>{c.order_count}</td>
                  <td>{money(c.sales)}</td>
                  <td>
                    <Button
                      variant="ghost compact"
                      onClick={() => setSelected(c)}
                    >
                      Ver historial
                      <ChevronRight size={15} />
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
            title="Aquí conocerás a tus clientes"
            description="Los datos se registran cuando alguien solicita un pedido en tu tienda."
          />
        )}
      </div>
      {selected && (
        <Modal
          title={"Historial · " + selected.name}
          onClose={() => setSelected(null)}
        >
          <ErrorBox message={historyError} />
          {loading ? (
            <Loading />
          ) : (
            <>
              <DataTable headers={["Pedido", "Estado", "Total"]}>
                {orders?.map((o) => (
                  <tr key={o.id}>
                    <td>{o.code}</td>
                    <td>
                      <Badge status={o.status} />
                    </td>
                    <td>{money(o.total)}</td>
                  </tr>
                ))}
              </DataTable>
              <LoadMore
                hasMore={hasMoreOrders}
                loading={loadingMoreOrders}
                onLoadMore={loadMoreOrders}
              />
            </>
          )}
        </Modal>
      )}
    </>
  );
}
