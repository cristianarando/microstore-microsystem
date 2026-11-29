import { useState } from "react";
import { ChevronRight, Pencil, Trash2 } from "lucide-react";
import { command } from "../../core/api";
import { money } from "../../core/format";
import { can, useApp } from "../../core/context";
import { useDebouncedValue, usePagedData } from "../../core/hooks";
import {
  Badge,
  Button,
  DataTable,
  Empty,
  ErrorBox,
  Field,
  Form,
  IconActionButton,
  Loading,
  LoadMore,
  Modal,
  PageHeading,
  SearchBox,
} from "../../components";

type CustomerModal =
  | { kind: "edit"; item: any }
  | { kind: "delete"; item: any }
  | null;

export function CustomersPage() {
  const { revision, refresh, user } = useApp(),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState<"ALL" | "WITH_ORDERS" | "WITHOUT_ORDERS">(
      "ALL",
    ),
    [modal, setModal] = useState<CustomerModal>(null),
    debounced = useDebouncedValue(search.trim()),
    { data, error, hasMore, loadingMore, loadMore } = usePagedData<any>(
      "/admin/customers" +
        (debounced ? "?q=" + encodeURIComponent(debounced) : ""),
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

  const withOrdersCount =
    data?.filter((c) => Number(c.order_count) > 0).length ?? 0;
  const withoutOrdersCount =
    data?.filter((c) => Number(c.order_count) === 0).length ?? 0;
  const items =
    data?.filter((c) => {
      if (filter === "WITH_ORDERS" && Number(c.order_count) === 0) return false;
      if (filter === "WITHOUT_ORDERS" && Number(c.order_count) > 0)
        return false;
      return (c.name + c.phone).toLowerCase().includes(search.toLowerCase());
    }) ?? [];

  return (
    <>
      <PageHeading
        title="Clientes"
        description="Las personas que compran en tu comercio. Datos mínimos, relaciones más claras."
      />
      <div className="tabs">
        {[
          ["ALL", "Todos", data?.length ?? 0],
          ["WITH_ORDERS", "Con pedidos", withOrdersCount],
          ["WITHOUT_ORDERS", "Sin pedidos", withoutOrdersCount],
        ].map(([key, label, count]) => (
          <button
            key={String(key)}
            type="button"
            className={filter === key ? "active" : ""}
            aria-pressed={filter === key}
            onClick={() =>
              setFilter(key as "ALL" | "WITH_ORDERS" | "WITHOUT_ORDERS")
            }
          >
            {label}
            <span>{count}</span>
          </button>
        ))}
      </div>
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
                    <div className="row-actions">
                      <Button
                        variant="ghost compact"
                        onClick={() => setSelected(c)}
                      >
                        Ver historial
                        <ChevronRight size={15} />
                      </Button>
                      <IconActionButton
                        label="Editar"
                        icon={<Pencil size={15} />}
                        onClick={() => setModal({ kind: "edit", item: c })}
                      />
                      {can(user, "finance") && Number(c.order_count) === 0 && (
                        <IconActionButton
                          label="Eliminar"
                          tone="danger"
                          icon={<Trash2 size={15} />}
                          onClick={() => setModal({ kind: "delete", item: c })}
                        />
                      )}
                    </div>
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
      {modal?.kind === "edit" && (
        <Modal
          title={"Editar cliente · " + modal.item.name}
          onClose={() => setModal(null)}
        >
          <Form
            onCancel={() => setModal(null)}
            onDone={() => {
              setModal(null);
              refresh();
            }}
            onSubmit={(f) =>
              command(
                "/admin/customers/" + modal.item.id,
                Object.fromEntries(f),
                "PATCH",
              )
            }
          >
            <Field label="Nombre">
              <input name="name" defaultValue={modal.item.name} required />
            </Field>
            <Field
              label="Teléfono"
              hint="Celular boliviano de 8 dígitos (ej. 70012345)."
            >
              <input name="phone" defaultValue={modal.item.phone} required />
            </Field>
          </Form>
        </Modal>
      )}
      {modal?.kind === "delete" && (
        <Modal
          title={"Eliminar cliente · " + modal.item.name}
          onClose={() => setModal(null)}
        >
          <Form
            submit="Eliminar definitivamente"
            onCancel={() => setModal(null)}
            onDone={() => {
              setModal(null);
              refresh();
            }}
            onSubmit={() =>
              command("/admin/customers/" + modal.item.id, {}, "DELETE")
            }
          >
            <p>
              Este cliente no tiene pedidos registrados y se eliminará de forma
              permanente.
            </p>
          </Form>
        </Modal>
      )}
    </>
  );
}
