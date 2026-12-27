import { useState } from "react";
import { Download, Pencil, Plus } from "lucide-react";
import { foldSearch, matchesVariant } from "../../../shared/product-search";
import { branchUrl, command } from "../../core/api";
import { money } from "../../core/format";
import { can, useApp } from "../../core/context";
import {
  useAction,
  useData,
  useDebouncedValue,
  usePagedData,
} from "../../core/hooks";
import {
  Button,
  DataTable,
  Empty,
  ErrorBox,
  Loading,
  LoadMore,
  PageHeading,
  ProductArt,
  SearchBox,
} from "../../components";
import { ProductCreateModal } from "./ProductCreateModal";
import { ProductEditModal } from "./ProductEditModal";
import { ProductImportModal } from "./ProductImportModal";

export function ProductsPage() {
  const { revision, refresh, user } = useApp(),
    [showArchived, setShowArchived] = useState(false),
    [search, setSearch] = useState(""),
    [category, setCategory] = useState(""),
    debounced = useDebouncedValue(search.trim()),
    { data: categories } = useData<{ id: string; name: string }[]>(
      "/admin/categories",
      revision,
    ),
    { data, error, loading, hasMore, loadingMore, loadMore } =
      usePagedData<any>(
        "/admin/products?" +
          new URLSearchParams({
            q: debounced,
            category,
            archived: showArchived ? "1" : "0",
          }),
        revision,
      ),
    [modal, setModal] = useState<any>(null),
    action = useAction();
  const words = foldSearch(search.trim()).split(/\s+/);
  const items =
    data?.filter(
      (p) =>
        matchesVariant(words, p) && (!category || p.category_id === category),
    ) ?? [];
  const filtered = Boolean(search.trim() || category);
  return (
    <>
      <PageHeading
        title="Productos"
        description="Tu catálogo, organizado y siempre al día."
        actions={
          can(user, "finance") && (
            <>
              {can(user, "owner") && (
                <a
                  className="button secondary"
                  href={branchUrl("/api/v1/admin/exports/catalog?format=csv")}
                  download
                >
                  Exportar catálogo CSV
                </a>
              )}
              <Button variant="secondary" onClick={() => setModal("import")}>
                <Download size={16} />
                Importar CSV
              </Button>
              <Button onClick={() => setModal("new")}>
                <Plus size={17} />
                Nuevo producto
              </Button>
            </>
          )
        }
      />
      <ErrorBox message={error || action.error} />
      {(hasMore || filtered) && (
        <p className="info-note">
          Las cifras corresponden a las variantes cargadas de esta búsqueda.
        </p>
      )}
      <div className="mini-stats">
        {showArchived ? (
          <>
            <div>
              <span>Variantes archivadas</span>
              <strong>{data?.length ?? 0}</strong>
            </div>
            <div>
              <span>Productos archivados</span>
              <strong>{new Set(data?.map((p) => p.product_id)).size}</strong>
            </div>
            <div>
              <span>Stock retenido</span>
              <strong>
                {data?.reduce((s, p) => s + (p.counted ? p.on_hand : 0), 0) ??
                  0}
              </strong>
            </div>
          </>
        ) : (
          <>
            <div>
              <span>Variantes activas</span>
              <strong>{data?.filter((p) => p.active).length ?? 0}</strong>
            </div>
            <div>
              <span>Publicadas en la tienda</span>
              <strong>
                {data?.filter((p) => p.active && p.published).length ?? 0}
              </strong>
            </div>
            <div>
              <span>Con stock bajo</span>
              <strong>
                {data?.filter(
                  (p) =>
                    p.active &&
                    p.counted &&
                    p.offered &&
                    p.on_hand - p.reserved <= p.minimum,
                ).length ?? 0}
              </strong>
            </div>
          </>
        )}
      </div>
      <div className="panel">
        <div className="table-toolbar">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Buscar producto, variante o SKU…"
          />
          <select
            aria-label="Filtrar categoría"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">Todas las categorías</option>
            {categories?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {can(user, "finance") && (
            <Button
              variant="secondary compact"
              onClick={() => setShowArchived((current) => !current)}
            >
              {showArchived ? "Ver activos" : "Ver archivados"}
            </Button>
          )}
          <span className="muted">
            {items.length} {items.length === 1 ? "variante" : "variantes"}
          </span>
        </div>
        {loading || search.trim() !== debounced ? (
          <Loading />
        ) : items.length ? (
          <DataTable
            headers={[
              "Producto",
              "SKU",
              "Categoría",
              "Disponible",
              "Precio de venta",
              "Visibilidad",
              "",
            ]}
          >
            {items.map((p) => (
              <tr key={p.id}>
                <td>
                  <div className="product-cell">
                    <ProductArt product={p} small />
                    <div>
                      <strong>{p.name}</strong>
                      <small>{p.attributes}</small>
                    </div>
                  </div>
                </td>
                <td className="mono">{p.sku}</td>
                <td>{p.category ?? "Sin categoría"}</td>
                <td>
                  <span
                    className={
                      "stock-number " + (p.available <= p.minimum ? "low" : "")
                    }
                  >
                    {p.counted
                      ? p.available + " unid."
                      : p.available
                        ? "Sin conteo"
                        : "Agotado"}
                  </span>
                </td>
                <td className="numeric">{money(p.price)}</td>
                <td>
                  <span
                    className={
                      "visibility " +
                      (!p.archived && p.published && p.active ? "active" : "")
                    }
                  >
                    {p.archived
                      ? "Archivado"
                      : p.active
                        ? p.published
                          ? "Publicado"
                          : "Oculto"
                        : "Desactivada"}
                  </span>
                </td>
                <td>
                  {can(user, "finance") &&
                    (p.archived ? (
                      <Button
                        variant="secondary compact"
                        busy={action.busy}
                        onClick={() =>
                          action.run(() =>
                            command(
                              "/admin/products/" + p.product_id + "/unarchive",
                            ),
                          )
                        }
                      >
                        Restaurar
                      </Button>
                    ) : (
                      <Button
                        variant="ghost compact"
                        onClick={() =>
                          setModal({ editProductId: p.product_id })
                        }
                      >
                        <Pencil size={15} />
                        Editar
                      </Button>
                    ))}
                </td>
              </tr>
            ))}
          </DataTable>
        ) : showArchived ? (
          <Empty
            title={
              filtered
                ? "Sin archivados que coincidan"
                : "No hay productos archivados"
            }
            description={
              filtered
                ? "Prueba otro término o quita el filtro de categoría."
                : "Cuando archives un producto aparecerá aquí y podrás restaurarlo cuando quieras."
            }
          />
        ) : (
          <Empty
            title={filtered ? "Sin coincidencias" : "Tu catálogo empieza aquí"}
            description={
              filtered
                ? "Prueba otro nombre, SKU o categoría."
                : "Crea tu primer producto, añade variantes y registra sus existencias."
            }
            action={
              !filtered &&
              can(user, "finance") && (
                <Button onClick={() => setModal("new")}>
                  <Plus size={16} />
                  Crear producto
                </Button>
              )
            }
          />
        )}
        <LoadMore
          hasMore={search.trim() === debounced && hasMore}
          loading={loadingMore}
          onLoadMore={loadMore}
        />
      </div>
      {modal === "new" && (
        <ProductCreateModal
          onClose={() => setModal(null)}
          onDone={() => {
            setModal(null);
            refresh();
          }}
        />
      )}
      {modal === "import" && (
        <ProductImportModal onClose={() => setModal(null)} />
      )}
      {modal?.editProductId && (
        <ProductEditModal
          productId={modal.editProductId}
          onClose={() => setModal(null)}
        />
      )}
    </>
  );
}
