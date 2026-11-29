import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button, ErrorBox, IconActionButton, Panel } from "../../components";

export function CategoriesPanel({
  categories,
  categoriesError,
  onOpenModal,
}: {
  categories: any[] | null;
  categoriesError: string;
  onOpenModal: (modal: any) => void;
}) {
  return (
    <Panel
      title="Categorías"
      description="Se guardan aparte sin afectar los datos del comercio"
      action={
        <Button
          type="button"
          variant="ghost compact"
          onClick={() => onOpenModal("category")}
        >
          <Plus size={15} />
          Añadir
        </Button>
      }
    >
      <ErrorBox message={categoriesError} />
      {categories?.map((c) => (
        <div className="setting-row" key={c.id}>
          <span>
            <strong>{c.name}</strong>
            <small>
              {c.product_count
                ? `${c.product_count} producto${c.product_count === 1 ? "" : "s"} activo${c.product_count === 1 ? "" : "s"}`
                : "Sin productos activos"}
            </small>
          </span>
          <div className="row-actions">
            <IconActionButton
              label="Editar"
              icon={<Pencil size={15} />}
              onClick={() => onOpenModal({ editCategory: c })}
            />
            <IconActionButton
              label="Eliminar"
              tone="danger"
              icon={<Trash2 size={15} />}
              onClick={() => onOpenModal({ deleteCategory: c })}
            />
          </div>
        </div>
      ))}
      {categories && !categories.length && (
        <p className="info-note">Aún no hay categorías creadas.</p>
      )}
    </Panel>
  );
}
