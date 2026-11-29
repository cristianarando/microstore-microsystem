import { useState } from "react";
import { Plus } from "lucide-react";
import {
  combinationKey,
  maxProductVariants,
  variantLabel,
  type VariantOption,
} from "../../../shared/variant-options";
import { command } from "../../core/api";
import { toCents } from "../../core/format";
import { fstr, useData } from "../../core/hooks";
import { Button, Field, Form, Modal } from "../../components";
import { VariantAttributes } from "./VariantAttributes";
import { VariantGenerator } from "./VariantGenerator";

function newVariant(options: VariantOption[] = []) {
  return {
    key: crypto.randomUUID(),
    options,
    sku: "",
    barcode: "",
    attributes: "Única",
    price: "",
    cost: "",
    initial_stock: 0,
    minimum: 3,
  };
}

export function ProductCreateModal({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: () => void;
}) {
  const { data: categories } = useData<any[]>("/admin/categories"),
    [variants, setVariants] = useState(() => [newVariant()]);
  function patch(key: string, changes: Partial<ReturnType<typeof newVariant>>) {
    setVariants((items) =>
      items.map((item) => (item.key === key ? { ...item, ...changes } : item)),
    );
  }
  return (
    <Modal title="Nuevo producto" onClose={onClose} wide dismissible={false}>
      <Form
        submit="Crear producto"
        onCancel={onClose}
        onDone={onDone}
        onSubmit={async (f) =>
          command("/admin/products", {
            name: fstr(f, "name"),
            description: fstr(f, "description"),
            category_id: f.get("category_id") || null,
            published: f.get("published") === "on",
            variants: variants.map(({ key, ...v }) => ({
              ...v,
              attributes: v.options.length
                ? variantLabel(v.options)
                : v.attributes,
              price: toCents(v.price),
              cost: v.cost ? toCents(v.cost) : null,
            })),
          })
        }
      >
        <div className="form-grid">
          <Field label="Nombre del producto">
            <input name="name" required placeholder="Ej. Camiseta de algodón" />
          </Field>
          <Field label="Categoría">
            <select name="category_id">
              <option value="">Sin categoría</option>
              {categories?.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Descripción">
          <textarea name="description" rows={2} />
        </Field>
        <h3>Variantes e inventario inicial</h3>
        <VariantGenerator
          onGenerate={(groups, defaults) => {
            const first = variants[0];
            const pristine =
              variants.length === 1 &&
              !first.options.length &&
              first.attributes === "Única" &&
              !first.sku &&
              !first.barcode &&
              !first.price &&
              !first.cost &&
              !first.initial_stock &&
              first.minimum === 3;
            const keep = pristine ? [] : variants;
            const keys = new Set(keep.map((v) => combinationKey(v.options)));
            const unique = groups.filter((g) => !keys.has(combinationKey(g)));
            if (keep.length + unique.length > maxProductVariants)
              throw new Error(
                "Reduce las combinaciones para respetar el máximo de 100 variantes por producto.",
              );
            const skus = new Set(keep.map((v) => v.sku));
            let index = 0;
            const additions = unique.map((options) => {
              let sku = "";
              if (defaults.sku) {
                do {
                  sku = defaults.sku + "-" + String(++index).padStart(2, "0");
                } while (skus.has(sku));
                skus.add(sku);
              }
              return {
                ...newVariant(options),
                sku,
                price: defaults.price,
                initial_stock: defaults.stock,
              };
            });
            if (additions.length) setVariants([...keep, ...additions]);
            return additions.length;
          }}
        />
        {variants.map((v, i) => (
          <fieldset className="variant-editor variant-draft" key={v.key}>
            <legend>
              {v.options.length
                ? variantLabel(v.options)
                : "Variante " + (i + 1)}
            </legend>
            <VariantAttributes
              options={v.options}
              label={v.attributes}
              setOptions={(options) => patch(v.key, { options })}
              setLabel={(attributes) => patch(v.key, { attributes })}
            />
            <Field label="SKU único">
              <input
                value={v.sku}
                required
                maxLength={200}
                onChange={(e) => patch(v.key, { sku: e.target.value })}
              />
            </Field>
            <Field label="Código de barras (opcional)">
              <input
                value={v.barcode}
                maxLength={100}
                onChange={(e) => patch(v.key, { barcode: e.target.value })}
              />
            </Field>
            <Field label="Precio (Bs)">
              <input
                type="number"
                required
                min="0"
                max="1000000"
                step="0.01"
                value={v.price}
                onChange={(e) => patch(v.key, { price: e.target.value })}
              />
            </Field>
            <Field label="Costo (Bs, opcional)">
              <input
                type="number"
                min="0"
                max="1000000"
                step="0.01"
                value={v.cost}
                onChange={(e) => patch(v.key, { cost: e.target.value })}
              />
            </Field>
            <Field label="Stock inicial">
              <input
                type="number"
                required
                min="0"
                max="100000"
                value={v.initial_stock}
                onChange={(e) =>
                  patch(v.key, { initial_stock: Number(e.target.value) })
                }
              />
            </Field>
            <Field label="Mínimo">
              <input
                type="number"
                required
                min="0"
                max="10000"
                value={v.minimum}
                onChange={(e) =>
                  patch(v.key, { minimum: Number(e.target.value) })
                }
              />
            </Field>
            {variants.length > 1 && (
              <Button
                type="button"
                variant="ghost compact"
                onClick={() =>
                  setVariants(variants.filter((item) => item.key !== v.key))
                }
              >
                Quitar variante del borrador
              </Button>
            )}
          </fieldset>
        ))}
        {variants.length < maxProductVariants && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setVariants([...variants, newVariant()])}
          >
            <Plus size={16} /> Añadir variante
          </Button>
        )}
        <label className="checkbox">
          <input type="checkbox" name="published" defaultChecked />
          Publicar en la tienda online
        </label>
        <p className="info-note">
          El stock inicial quedará registrado como un movimiento auditable.
        </p>
      </Form>
    </Modal>
  );
}
