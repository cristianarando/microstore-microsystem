import { useEffect, useRef, useState } from "react";
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CircleMinus,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  catalogParams,
  catalogSorts,
  catalogUrl,
  initialFilters,
  priceInCents,
  readFilters,
  type CatalogFilters,
  type CatalogSort,
  type StockFilter,
} from "../../../shared/catalog";
import { useData } from "../../core/hooks";
import { Empty, ErrorBox, Loading, Modal } from "../../components";
import { useShopTitle } from "./use-shop-title";
import { Crumbs } from "./ShopFrame";
import { CatalogProducts } from "./CatalogProducts";
import { AttributeFilters } from "./AttributeFilters";
import type { Category, Selection } from "./shop-types";

const stockOptions = [
  { value: "all", label: "Todos" },
  { value: "available", label: "Disponibles", Icon: CheckCircle2 },
  { value: "soldout", label: "Agotados", Icon: CircleMinus },
] as const;

function StockOptions({
  value,
  change,
}: {
  value: StockFilter;
  change: (next: StockFilter) => void;
}) {
  return (
    <div className="stock-options" role="group" aria-label="Disponibilidad">
      {stockOptions.map((option) => {
        const Icon = "Icon" in option ? option.Icon : undefined;
        return (
          <button
            type="button"
            key={option.value}
            data-stock={option.value}
            aria-pressed={value === option.value}
            onClick={() => change(option.value)}
          >
            {Icon && <Icon size={15} aria-hidden="true" />}
            {option.label}
            {!Icon && value === option.value && (
              <Check size={14} aria-hidden="true" />
            )}
          </button>
        );
      })}
    </div>
  );
}

function FiltersForm({
  filters,
  categories,
  mobile,
}: {
  filters: CatalogFilters;
  categories: Category[];
  mobile: boolean;
}) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(filters),
    [error, setError] = useState("");
  const prevFilters = useRef(filters);
  useEffect(() => {
    const prev = prevFilters.current;
    prevFilters.current = filters;
    setDraft((current) => {
      const next = { ...current, page: filters.page };
      if (filters.category !== prev.category) next.category = filters.category;
      if (filters.q !== prev.q) next.q = filters.q;
      if (filters.sort !== prev.sort) next.sort = filters.sort;
      if (filters.stock !== prev.stock) next.stock = filters.stock;
      if (filters.min !== prev.min) next.min = filters.min;
      if (filters.max !== prev.max) next.max = filters.max;
      if (JSON.stringify(filters.options) !== JSON.stringify(prev.options))
        next.options = filters.options;
      return next;
    });
  }, [filters]);
  const previewParams = catalogParams(draft);
  if (draft.category) previewParams.set("category", draft.category);
  previewParams.set("count_only", "1");
  const min = priceInCents(draft.min),
    max = priceInCents(draft.max);
  const priceError =
    (draft.min && min === null) || (draft.max && max === null)
      ? "Ingresa un precio entre Bs 0 y Bs 1.000.000 con hasta dos decimales."
      : min !== null && max !== null && min > max
        ? "El precio mínimo debe ser menor o igual al máximo."
        : "";
  const preview =
    mobile && !priceError ? "/public/selection?" + previewParams : null;
  const [countPath, setCountPath] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setCountPath(preview), 200);
    return () => clearTimeout(timer);
  }, [preview]);
  const { data: count } = useData<{ total: number }>(mobile ? countPath : null);
  function selectFacet(patch: Partial<CatalogFilters>) {
    const next = { ...draft, ...patch, page: 1 };
    setError(priceError);
    if (mobile || priceError) setDraft(next);
    else navigate(catalogUrl(next));
  }
  function update(key: keyof CatalogFilters, value: string) {
    setError("");
    setDraft((previous) => ({ ...previous, [key]: value }));
  }
  return (
    <form
      className="market-filters"
      onSubmit={(e) => {
        e.preventDefault();
        if (priceError) {
          setError(priceError);
          return;
        }
        navigate(catalogUrl({ ...draft, page: 1 }), { replace: mobile });
      }}
    >
      {!mobile && (
        <div className="filter-heading">
          <h2>
            <SlidersHorizontal size={18} /> Filtros
          </h2>
        </div>
      )}
      <label className="filter-block">
        Categoría
        <select
          value={draft.category}
          onChange={(e) =>
            selectFacet({ category: e.target.value, options: [] })
          }
        >
          <option value="">Todas las categorías</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <AttributeFilters
        category={draft.category}
        query={draft.q}
        selected={draft.options}
        change={(options) => selectFacet({ options })}
      />
      {mobile && (
        <fieldset>
          <legend>Disponibilidad</legend>
          <StockOptions
            value={draft.stock}
            change={(stock) => update("stock", stock)}
          />
        </fieldset>
      )}
      <fieldset>
        <legend>Precio en Bs</legend>
        <div className="price-fields">
          <label>
            Desde
            <input
              inputMode="decimal"
              value={draft.min}
              placeholder="0"
              onChange={(e) => update("min", e.target.value)}
            />
          </label>
          <label>
            Hasta
            <input
              inputMode="decimal"
              value={draft.max}
              placeholder="Sin límite"
              onChange={(e) => update("max", e.target.value)}
            />
          </label>
        </div>
      </fieldset>
      <ErrorBox message={error} />
      <div className="filter-actions">
        <button className="market-primary" type="submit">
          Aplicar filtros{" "}
          {mobile && count && countPath === preview
            ? `· ${count.total} ${count.total === 1 ? "producto" : "productos"}`
            : ""}{" "}
          <ArrowRight size={16} />
        </button>
        {(draft.category ||
          draft.min ||
          draft.max ||
          draft.options.length > 0 ||
          draft.stock !== "all") && (
          <button
            type="button"
            className="filter-reset"
            onClick={() => {
              const reset = {
                ...initialFilters,
                q: filters.q,
                sort: filters.sort,
              };
              setDraft(reset);
              setError("");
              if (!mobile) navigate(catalogUrl(reset));
            }}
          >
            <RotateCcw size={14} /> Quitar filtros
          </button>
        )}
      </div>
    </form>
  );
}

export function CatalogPage({
  categories,
  edit = false,
}: {
  categories: Category[];
  edit?: boolean;
}) {
  const { categoryId } = useParams(),
    location = useLocation(),
    navigate = useNavigate();
  const params = new URLSearchParams(location.search),
    filters = readFilters(params, categoryId);
  const apiParams = catalogParams(filters);
  if (filters.category) apiParams.set("category", filters.category);
  const { data, error, loading } = useData<Selection>(
    "/public/selection?" + apiParams.toString(),
  );
  const categoryName = categories.find((c) => c.id === filters.category)?.name;
  const title = filters.q
    ? "Resultados para “" + filters.q + "”"
    : categoryName || "Catálogo";
  useShopTitle(edit ? "Filtrar productos" : title);
  const change = (patch: Partial<CatalogFilters>) =>
    navigate(catalogUrl({ ...filters, page: 1, ...patch }));
  if (!categoryId && params.has("category"))
    return <Navigate replace to={catalogUrl(filters, edit)} />;
  const chips: { key: string; label: string; remove: () => void }[] = [];
  if (filters.q)
    chips.push({
      key: "q",
      label: "Búsqueda: " + filters.q,
      remove: () => change({ q: "" }),
    });
  if (filters.category)
    chips.push({
      key: "category",
      label: categoryName ?? "Categoría",
      remove: () => change({ category: "" }),
    });
  if (filters.min || filters.max)
    chips.push({
      key: "price",
      label: [
        filters.min && "Desde Bs " + filters.min,
        filters.max && "Hasta Bs " + filters.max,
      ]
        .filter(Boolean)
        .join(" · "),
      remove: () => change({ min: "", max: "" }),
    });
  if (filters.stock !== "all")
    chips.push({
      key: "stock",
      label: filters.stock === "available" ? "Disponibles" : "Agotados",
      remove: () => change({ stock: "all" }),
    });
  for (const opt of filters.options)
    chips.push({
      key: JSON.stringify([opt.name, opt.value]),
      label: opt.name + ": " + opt.value,
      remove: () =>
        change({ options: filters.options.filter((o) => o !== opt) }),
    });
  const activeCount =
    filters.options.length +
    Number(!!filters.category) +
    Number(!!(filters.min || filters.max)) +
    Number(filters.stock !== "all");
  return (
    <main className="market-wrap market-page">
      {edit && (
        <div className="filter-sheet">
          <Modal
            title="Filtrar productos"
            onClose={() =>
              location.state?.filterSheet
                ? navigate(-1)
                : navigate(catalogUrl(filters), { replace: true })
            }
          >
            <FiltersForm
              key="mobile"
              filters={filters}
              categories={categories}
              mobile
            />
          </Modal>
        </div>
      )}
      <Crumbs
        current={title}
        parent={
          filters.category
            ? { label: "Categorías", to: "/categorias" }
            : undefined
        }
      />
      <div className="catalog-title">
        <h1>{title}</h1>
        {data && (
          <span role="status">
            {data.total} {data.total === 1 ? "producto" : "productos"}
          </span>
        )}
      </div>
      <div className="catalog-layout">
        <aside className="market-sidebar" aria-label="Filtrar catálogo">
          {!edit && (
            <FiltersForm
              key="desktop"
              filters={filters}
              categories={categories}
              mobile={false}
            />
          )}
        </aside>
        <div className="catalog-results">
          <div className="catalog-toolbar">
            <StockOptions
              value={filters.stock}
              change={(stock) => change({ stock })}
            />
            <Link
              className="mobile-filter"
              to={catalogUrl(filters, true)}
              state={{ filterSheet: true }}
              aria-haspopup="dialog"
            >
              <SlidersHorizontal size={16} />
              Filtros{activeCount > 0 && <b>{activeCount}</b>}
            </Link>
            <label className="sort-field">
              Ordenar por
              <select
                value={filters.sort}
                onChange={(e) =>
                  change({ sort: e.target.value as CatalogSort })
                }
              >
                {Object.entries(catalogSorts).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {chips.length > 0 && (
            <div className="applied-filters" aria-label="Filtros aplicados">
              {chips.map((c) => (
                <button
                  key={c.key}
                  aria-label={"Quitar " + c.label}
                  onClick={c.remove}
                >
                  {c.label}
                  <X size={13} />
                </button>
              ))}
            </div>
          )}
          {error ? (
            <ErrorBox message={error} />
          ) : loading ? (
            <Loading />
          ) : data?.items.length ? (
            <CatalogProducts items={data.items} />
          ) : (
            <Empty
              title={
                filters.page > 1
                  ? "Esta página ya no tiene productos"
                  : chips.length || filters.stock !== "all"
                    ? "Sin productos con estos filtros"
                    : "Aún no hay productos publicados"
              }
              description={
                chips.length || filters.stock !== "all" || filters.page > 1
                  ? "Puedes volver a explorar todos los productos de la tienda."
                  : "Vuelve más adelante para ver el catálogo."
              }
              action={
                <Link className="market-back" to="/catalogo">
                  Ver todos los productos <ArrowRight size={15} />
                </Link>
              }
            />
          )}
          {data && (filters.page > 1 || data.has_more) && (
            <nav
              className="market-pagination"
              aria-label="Páginas del catálogo"
            >
              {filters.page > 1 && (
                <Link to={catalogUrl({ ...filters, page: filters.page - 1 })}>
                  <ArrowLeft size={16} /> Anterior
                </Link>
              )}
              <span>Página {filters.page}</span>
              {data.has_more && (
                <Link to={catalogUrl({ ...filters, page: filters.page + 1 })}>
                  Siguiente <ArrowRight size={16} />
                </Link>
              )}
            </nav>
          )}
        </div>
      </div>
    </main>
  );
}
