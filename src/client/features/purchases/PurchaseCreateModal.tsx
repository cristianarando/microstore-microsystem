import { useState } from "react";
import { Plus } from "lucide-react";
import { command } from "../../core/api";
import { toCents } from "../../core/format";
import { useApp } from "../../core/context";
import { Button, Field, Form, Modal, MoneyInput } from "../../components";

export function PurchaseCreateModal({
  products,
  suppliers,
  onClose,
}: {
  products: any[] | null;
  suppliers: any[] | null;
  onClose: () => void;
}) {
  const { refresh } = useApp(),
    [lines, setLines] = useState([
      { key: crypto.randomUUID(), variant_id: "", quantity: 1, cost: "" },
    ]);
  const activeSuppliers = suppliers?.filter((s) => s.active !== 0) ?? [];
  return (
    <Modal title="Nueva orden de compra" onClose={onClose} wide>
      <Form
        submit="Crear orden de compra"
        onCancel={onClose}
        onDone={() => {
          refresh();
          onClose();
        }}
        onSubmit={(f) =>
          command("/admin/purchases", {
            supplier_id: String(f.get("supplier_id")),
            items: lines.map((l) => ({
              variant_id: l.variant_id,
              quantity: l.quantity,
              cost: toCents(l.cost),
            })),
          })
        }
      >
        <Field
          label="Proveedor"
          hint={
            activeSuppliers.length
              ? undefined
              : "No hay proveedores activos. Activa o crea uno antes de registrar la compra."
          }
        >
          <select name="supplier_id" required>
            <option value="">Selecciona un proveedor</option>
            {activeSuppliers.map((s) => (
              <option value={s.id} key={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        {lines.map((line, index) => (
          <div className="purchase-line-editor" key={line.key}>
            <Field label={"Producto " + (index + 1)}>
              <select
                value={line.variant_id}
                required
                onChange={(e) =>
                  setLines(
                    lines.map((l) =>
                      l === line ? { ...l, variant_id: e.target.value } : l,
                    ),
                  )
                }
              >
                <option value="">Selecciona una variante</option>
                {products
                  ?.filter((p) => p.active)
                  .map((p) => (
                    <option value={p.id} key={p.id}>
                      {p.name} · {p.attributes} · {p.sku}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Cantidad">
              <input
                type="number"
                min="1"
                max="100000"
                value={line.quantity}
                required
                onChange={(e) =>
                  setLines(
                    lines.map((l) =>
                      l === line
                        ? { ...l, quantity: Number(e.target.value) }
                        : l,
                    ),
                  )
                }
              />
            </Field>
            <Field label="Costo unitario">
              <MoneyInput
                value={line.cost}
                onChange={(e) =>
                  setLines(
                    lines.map((l) =>
                      l === line ? { ...l, cost: e.target.value } : l,
                    ),
                  )
                }
              />
            </Field>
            <Button
              variant="ghost compact"
              type="button"
              disabled={lines.length === 1}
              onClick={() => setLines(lines.filter((l) => l !== line))}
            >
              Quitar
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="secondary"
          disabled={lines.length >= 100}
          onClick={() =>
            setLines([
              ...lines,
              {
                key: crypto.randomUUID(),
                variant_id: "",
                quantity: 1,
                cost: "",
              },
            ])
          }
        >
          <Plus size={15} />
          Añadir línea
        </Button>
        <p className="info-note">
          La orden no altera stock ni caja. Registra cada recepción cuando
          llegue la mercadería.
        </p>
      </Form>
    </Modal>
  );
}
