import { useState } from "react";
import { Plus } from "lucide-react";
import type { VariantOption } from "../../../shared/variant-options";
import { command } from "../../core/api";
import { toCents } from "../../core/format";
import { useApp } from "../../core/context";
import { Button, Field, Form, Modal, MoneyInput } from "../../components";
import { VariantFormFields } from "./VariantAttributes";

export function VariantControls({
  product,
  variants,
}: {
  product: any;
  variants: any[];
}) {
  const { refresh } = useApp(),
    [open, setOpen] = useState(false),
    [selected, setSelected] = useState<any>(null);
  return (
    <>
      <div className="section-heading">
        <h3>Gestión de variantes</h3>
        <Button
          type="button"
          variant="secondary compact"
          onClick={() => setOpen(true)}
        >
          <Plus size={15} />
          Añadir variante
        </Button>
      </div>
      <div className="variant-controls">
        {variants.map((v) => (
          <div key={v.id}>
            <span>
              {v.sku} · {v.attributes}
              <small>
                {v.active ? "Activa" : "Desactivada"} · {v.on_hand} físico /{" "}
                {v.reserved} reservado
              </small>
            </span>
            <Button
              type="button"
              variant="ghost compact"
              disabled={v.active && v.reserved > 0}
              onClick={() => setSelected(v)}
            >
              {v.active ? "Desactivar" : "Activar"}
            </Button>
          </div>
        ))}
      </div>
      {open && (
        <Modal
          title="Nueva variante"
          onClose={() => setOpen(false)}
          dismissible={false}
        >
          <Form
            submit="Añadir variante"
            onCancel={() => setOpen(false)}
            onDone={() => {
              setOpen(false);
              refresh();
            }}
            onSubmit={(f) =>
              command("/admin/products/" + product.product_id + "/variants", {
                product_version: product.product_version,
                sku: String(f.get("sku")),
                attributes: String(f.get("attributes")),
                options: JSON.parse(String(f.get("options"))),
                barcode: String(f.get("barcode")),
                price: toCents(f.get("price")),
                cost: f.get("cost") ? toCents(f.get("cost")) : null,
                minimum: Number(f.get("minimum")),
                initial_stock: Number(f.get("stock")),
              })
            }
          >
            <Field label="SKU único">
              <input name="sku" required />
            </Field>
            <VariantFormFields
              prefix=""
              initialLabel=""
              initialOptions={(
                variants.find((v) => v.options?.length)?.options ?? []
              ).map((o: VariantOption) => ({ name: o.name, value: "" }))}
            />
            <Field label="Código de barras">
              <input name="barcode" />
            </Field>
            <div className="form-grid">
              <Field label="Precio">
                <MoneyInput name="price" />
              </Field>
              <Field label="Costo (opcional)">
                <MoneyInput name="cost" required={false} />
              </Field>
              <Field label="Stock inicial">
                <input
                  name="stock"
                  type="number"
                  min="0"
                  max="100000"
                  defaultValue={0}
                  required
                />
              </Field>
              <Field label="Mínimo">
                <input
                  name="minimum"
                  type="number"
                  min="0"
                  defaultValue={3}
                  required
                />
              </Field>
            </div>
          </Form>
        </Modal>
      )}
      {selected && (
        <Modal
          title={selected.active ? "Desactivar variante" : "Activar variante"}
          onClose={() => setSelected(null)}
        >
          <Form
            submit="Confirmar"
            onCancel={() => setSelected(null)}
            onDone={() => {
              setSelected(null);
              refresh();
            }}
            onSubmit={() =>
              command("/admin/variants/" + selected.id + "/status", {
                active: !selected.active,
                version: selected.version,
              })
            }
          >
            <p className="notice">
              {selected.active
                ? "El historial se conserva. Una variante desactivada no se puede vender ni solicitar. Primero debes resolver sus reservas."
                : "La variante volverá a estar disponible en el catálogo y en el punto de venta."}
            </p>
          </Form>
        </Modal>
      )}
    </>
  );
}
