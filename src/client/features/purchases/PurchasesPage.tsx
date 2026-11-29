import { useState } from "react";
import { Pencil, Plus, Power, Trash2, Users } from "lucide-react";
import { command } from "../../core/api";
import { date, money, toCents } from "../../core/format";
import { useApp } from "../../core/context";
import { useAction, useData, usePagedData } from "../../core/hooks";
import {
  Badge,
  Button,
  DataTable,
  Empty,
  ErrorBox,
  Field,
  Form,
  IconActionButton,
  LoadMore,
  Modal,
  MoneyInput,
  PageHeading,
  Panel,
} from "../../components";
import { PurchaseCreateModal } from "./PurchaseCreateModal";

export function PurchasesPage() {
  const { revision, refresh } = useApp(),
    {
      data: purchases,
      error,
      hasMore,
      loadingMore,
      loadMore,
    } = usePagedData<any>("/admin/purchases", revision),
    { data: suppliers } = useData<any[]>("/admin/suppliers", revision),
    { data: products } = useData<any[]>("/admin/products", revision),
    [showInactiveSuppliers, setShowInactiveSuppliers] = useState(false),
    [modal, setModal] = useState<any>(null),
    action = useAction();

  const activeSuppliers = suppliers?.filter((s) => s.active !== 0) ?? [];
  const inactiveSuppliers = suppliers?.filter((s) => s.active === 0) ?? [];
  const visibleSuppliers = showInactiveSuppliers
    ? inactiveSuppliers
    : activeSuppliers;

  return (
    <>
      <PageHeading
        title="Compras y proveedores"
        description="Planifica tu reposición. El stock cambia únicamente al recibir mercadería."
        actions={
          <>
            <Button variant="secondary" onClick={() => setModal("supplier")}>
              <Users size={16} />
              Nuevo proveedor
            </Button>
            <Button onClick={() => setModal("purchase")}>
              <Plus size={16} />
              Nueva compra
            </Button>
          </>
        }
      />
      <ErrorBox message={error || action.error} />
      {purchases?.length ? (
        <div className="purchase-grid">
          {purchases.map((p) => (
            <Panel
              title={p.supplier}
              description={date(p.created_at)}
              action={
                <div className="row-actions">
                  <Badge status={p.status} />
                  {["ORDERED", "PARTIALLY_RECEIVED"].includes(p.status) && (
                    <Button
                      variant="ghost compact"
                      onClick={() => setModal({ cancelPurchase: p })}
                    >
                      Cancelar pendiente
                    </Button>
                  )}
                </div>
              }
              key={p.id}
            >
              <DataTable
                headers={["Producto", "Pedido", "Recibido", "Costo", ""]}
              >
                {p.items.map((i: any) => (
                  <tr key={i.id}>
                    <td>
                      <strong>{i.name}</strong>
                      <small>{i.sku}</small>
                    </td>
                    <td>{i.quantity}</td>
                    <td>{i.received}</td>
                    <td>{money(i.cost)}</td>
                    <td>
                      {i.received < i.quantity &&
                        p.status !== "CANCELLED_REMAINDER" && (
                          <Button
                            variant="secondary compact"
                            onClick={() => setModal({ purchase: p, item: i })}
                          >
                            Recibir
                          </Button>
                        )}
                    </td>
                  </tr>
                ))}
              </DataTable>
            </Panel>
          ))}
          <LoadMore
            hasMore={hasMore}
            loading={loadingMore}
            onLoadMore={loadMore}
          />
        </div>
      ) : (
        <div className="panel">
          <Empty
            title="Planifica tu próxima compra"
            description="Registra un proveedor y crea una orden. Puedes recibirla en partes."
          />
        </div>
      )}
      <Panel
        title={showInactiveSuppliers ? "Proveedores inactivos" : "Proveedores"}
        description={`${activeSuppliers.length} activos${inactiveSuppliers.length ? ` · ${inactiveSuppliers.length} inactivos` : ""}`}
        action={
          (inactiveSuppliers.length > 0 || showInactiveSuppliers) && (
            <Button
              variant="ghost compact"
              onClick={() => setShowInactiveSuppliers((v) => !v)}
            >
              {showInactiveSuppliers
                ? "Ver activos"
                : `Ver inactivos (${inactiveSuppliers.length})`}
            </Button>
          )
        }
      >
        {visibleSuppliers.length ? (
          <DataTable
            headers={["Nombre", "Teléfono", "Compras", "Estado", "Notas", ""]}
          >
            {visibleSuppliers.map((s) => (
              <tr key={s.id}>
                <td>{s.name}</td>
                <td>{s.phone || "—"}</td>
                <td>{s.purchase_count ?? 0}</td>
                <td>
                  <span
                    className={"status-pill " + (s.active ? "active" : "inactive")}
                  >
                    {s.active ? "Activo" : "Inactivo"}
                  </span>
                </td>
                <td>{s.notes || "—"}</td>
                <td>
                  <div className="row-actions">
                    <IconActionButton
                      label="Editar"
                      icon={<Pencil size={15} />}
                      onClick={() => setModal({ supplier: s })}
                    />
                    <IconActionButton
                      label={s.active ? "Desactivar" : "Activar"}
                      busy={action.busy}
                      icon={<Power size={15} />}
                      onClick={() =>
                        action.run(() =>
                          command("/admin/suppliers/" + s.id + "/status", {
                            active: !s.active,
                          }),
                        )
                      }
                    />
                    {!s.purchase_count && (
                      <IconActionButton
                        label="Eliminar"
                        tone="danger"
                        icon={<Trash2 size={15} />}
                        onClick={() => setModal({ deleteSupplier: s })}
                      />
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <Empty
            title={
              showInactiveSuppliers
                ? "No hay proveedores inactivos"
                : "Aún no hay proveedores"
            }
            description={
              showInactiveSuppliers
                ? "Los proveedores desactivados aparecerán aquí para conservar el historial de compras."
                : "Añade los contactos que abastecen tu negocio."
            }
          />
        )}
      </Panel>
      {modal === "supplier" && (
        <Modal title="Nuevo proveedor" onClose={() => setModal(null)}>
          <Form
            onCancel={() => setModal(null)}
            onDone={() => {
              setModal(null);
              refresh();
            }}
            onSubmit={(f) => command("/admin/suppliers", Object.fromEntries(f))}
          >
            <Field label="Nombre">
              <input name="name" required />
            </Field>
            <Field label="Teléfono">
              <input name="phone" />
            </Field>
            <Field label="Notas">
              <textarea name="notes" />
            </Field>
          </Form>
        </Modal>
      )}
      {modal === "purchase" && (
        <PurchaseCreateModal
          products={products}
          suppliers={suppliers}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.supplier && (
        <Modal title="Editar proveedor" onClose={() => setModal(null)}>
          <Form
            onCancel={() => setModal(null)}
            onDone={() => {
              setModal(null);
              refresh();
            }}
            onSubmit={(f) =>
              command(
                "/admin/suppliers/" + modal.supplier.id,
                Object.fromEntries(f),
                "PATCH",
              )
            }
          >
            <Field label="Nombre">
              <input name="name" defaultValue={modal.supplier.name} required />
            </Field>
            <Field label="Teléfono">
              <input name="phone" defaultValue={modal.supplier.phone} />
            </Field>
            <Field label="Notas">
              <textarea name="notes" defaultValue={modal.supplier.notes} />
            </Field>
          </Form>
        </Modal>
      )}
      {modal?.item && (
        <Modal title="Recibir mercadería" onClose={() => setModal(null)}>
          <p>
            {modal.item.name} · Pendiente:{" "}
            {modal.item.quantity - modal.item.received} unidades.
          </p>
          <Form
            submit="Confirmar recepción"
            onCancel={() => setModal(null)}
            onDone={() => {
              setModal(null);
              refresh();
            }}
            onSubmit={(f) =>
              command("/admin/purchases/" + modal.purchase.id + "/receive", {
                item_id: modal.item.id,
                quantity: Number(f.get("quantity")),
                cost: toCents(f.get("cost")),
              })
            }
          >
            <Field label="Cantidad recibida">
              <input
                name="quantity"
                type="number"
                min="1"
                max={modal.item.quantity - modal.item.received}
                defaultValue={modal.item.quantity - modal.item.received}
                required
              />
            </Field>
            <Field label="Costo unitario real">
              <MoneyInput name="cost" defaultValue={modal.item.cost / 100} />
            </Field>
            <p className="info-note">
              Se actualizará el stock y el costo medio ponderado.
            </p>
          </Form>
        </Modal>
      )}
      {modal?.cancelPurchase && (
        <Modal
          title="Cancelar cantidades pendientes"
          onClose={() => setModal(null)}
        >
          <Form
            submit="Cancelar pendiente"
            onCancel={() => setModal(null)}
            onDone={() => {
              setModal(null);
              refresh();
            }}
            onSubmit={(f) =>
              command(
                "/admin/purchases/" +
                  modal.cancelPurchase.id +
                  "/cancel-remainder",
                {
                  version: modal.cancelPurchase.version,
                  reason: String(f.get("reason")),
                },
              )
            }
          >
            <Field label="Motivo">
              <textarea name="reason" minLength={3} required />
            </Field>
            <p className="notice">
              Las recepciones ya registradas conservan su stock e historial.
            </p>
          </Form>
        </Modal>
      )}
      {modal?.deleteSupplier && (
        <Modal
          title={"Eliminar proveedor · " + modal.deleteSupplier.name}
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
              command("/admin/suppliers/" + modal.deleteSupplier.id, {}, "DELETE")
            }
          >
            <p>
              Este proveedor no tiene órdenes de compra registradas y se
              eliminará de forma permanente.
            </p>
          </Form>
        </Modal>
      )}
    </>
  );
}
