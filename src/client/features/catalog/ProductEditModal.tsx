import { CountingForm } from "./CountingForm";
import { Archive } from "lucide-react";
import { command } from "../../core/api";
import { toCents } from "../../core/format";
import { useApp } from "../../core/context";
import { fstr, useAction, useData } from "../../core/hooks";
import { uploadImage } from "../../core/images";
import {
  Button,
  ErrorBox,
  Field,
  Form,
  Modal,
  MoneyInput,
} from "../../components";
import { VariantFormFields } from "./VariantAttributes";
import { VariantControls } from "./VariantControls";

export function ProductEditModal({
  productId,
  onClose,
}: {
  productId: string;
  onClose: () => void;
}) {
  const { refresh, user, revision } = useApp(),
    { data: categories } = useData<any[]>("/admin/categories"),
    {
      data: all,
      error,
      loading,
    } = useData<any[]>(
      "/admin/products?product_id=" + encodeURIComponent(productId),
      revision,
    ),
    variants = all ?? [],
    product = variants[0],
    action = useAction();
  if (!product)
    return (
      <Modal title="Editar producto" onClose={onClose}>
        <p className="info-note">
          {loading
            ? "Cargando variantes…"
            : error ||
              "Este producto ya no está disponible en la lista actual."}
        </p>
      </Modal>
    );
  return (
    <Modal title="Editar producto" onClose={onClose} wide dismissible={false}>
      <Form
        onCancel={onClose}
        onDone={() => {
          refresh();
          onClose();
        }}
        onSubmit={(f) =>
          command(
            "/admin/products/" + product.product_id,
            {
              name: fstr(f, "name"),
              description: fstr(f, "description"),
              published: f.get("published") === "on",
              ...(categories
                ? { category_id: f.get("category_id") || null }
                : {}),
              version: product.product_version,
              variants: variants.map((v) => ({
                id: v.id,
                sku: fstr(f, "sku-" + v.id),
                attributes: fstr(f, v.id + "-attributes"),
                options: JSON.parse(fstr(f, v.id + "-options")),
                barcode: fstr(f, "barcode-" + v.id),
                price: toCents(f.get("price-" + v.id)),
                minimum: Number(f.get("min-" + v.id)),
                version: v.version,
              })),
            },
            "PATCH",
          )
        }
      >
        <Field label="Nombre">
          <input name="name" defaultValue={product.name} required />
        </Field>
        <Field label="Descripción">
          <textarea name="description" defaultValue={product.description} />
        </Field>
        {categories && (
          <Field label="Categoría">
            <select name="category_id" defaultValue={product.category_id ?? ""}>
              <option value="">Sin categoría</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {variants.map((v) => (
          <div className="variant-editor" key={v.id}>
            {!v.active && (
              <p className="info-note">
                Variante desactivada (no aparece en la tienda ni en el POS).
              </p>
            )}
            <Field label="SKU">
              <input name={"sku-" + v.id} defaultValue={v.sku} required />
            </Field>
            <VariantFormFields
              prefix={v.id + "-"}
              initialOptions={v.options}
              initialLabel={v.attributes}
            />
            <Field label="Código de barras">
              <input name={"barcode-" + v.id} defaultValue={v.barcode ?? ""} />
            </Field>
            <Field label="Precio de venta">
              <MoneyInput name={"price-" + v.id} defaultValue={v.price / 100} />
            </Field>
            <Field label="Stock mínimo">
              <input
                type="number"
                name={"min-" + v.id}
                min="0"
                defaultValue={v.minimum}
              />
            </Field>
          </div>
        ))}
        <label className="checkbox">
          <input
            name="published"
            type="checkbox"
            defaultChecked={!!product.published}
          />
          Publicado
        </label>
      </Form>
      {user.role === "OWNER" && <CountingForm product={product} />}
      <VariantControls product={product} variants={variants} />
      <hr />
      <Field label="Imagen del producto">
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file)
              action.run(async () => {
                await uploadImage(
                  "/admin/products/" + product.product_id + "/images",
                  file,
                );
                refresh();
                onClose();
              });
          }}
        />
      </Field>
      <ErrorBox message={action.error} />
      <Button
        type="button"
        variant="danger"
        busy={action.busy}
        onClick={() => {
          if (confirm("¿Archivar este producto? Se conservará su historial."))
            action.run(async () => {
              await command(
                "/admin/products/" + product.product_id + "/archive",
              );
              onClose();
            });
        }}
      >
        <Archive size={16} />
        Archivar producto
      </Button>
    </Modal>
  );
}
