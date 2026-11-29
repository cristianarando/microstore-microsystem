import {
  optionText,
  type VariantOption,
} from "./variant-options";

export const catalogSorts = {
  name: "Nombre, de A a Z",
  newest: "Más recientes",
  price_asc: "Menor precio",
  price_desc: "Mayor precio",
} as const;
export const maxFilterValues = 100;

export type CatalogSort = keyof typeof catalogSorts;
export type StockFilter = "all" | "available" | "soldout";
export type CatalogFilters = {
  q: string;
  category: string;
  options: VariantOption[];
  stock: StockFilter;
  min: string;
  max: string;
  sort: CatalogSort;
  page: number;
};
export const initialFilters: CatalogFilters = {
  q: "",
  category: "",
  options: [],
  stock: "all",
  min: "",
  max: "",
  sort: "name",
  page: 1,
};

export function priceInCents(input: string) {
  const value = input.trim().replace(",", ".");
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return cents <= 100_000_000 ? cents : null;
}
export function readFilters(
  params: URLSearchParams,
  category?: string,
): CatalogFilters {
  const stock = params.get("stock"),
    sort = params.get("sort") ?? "";
  const min = params.get("min") ?? "",
    max = params.get("max") ?? "";
  const page = Number(params.get("page"));
  const options: VariantOption[] = [];
  for (const [key, raw] of params) {
    if (!key.startsWith("op.")) continue;
    const name = key.slice(3).trim(),
      value = raw.trim();
    if (
      name &&
      name.length <= 40 &&
      value &&
      value.length <= 80 &&
      !options.some((o) => optionText(o.name) === optionText(name) && optionText(o.value) === optionText(value))
    )
      options.push({ name, value });
    if (options.length === maxFilterValues) break;
  }
  return {
    q: (params.get("q") ?? params.get("search") ?? "").trim().slice(0, 100),
    category: category ?? params.get("category") ?? "",
    options,
    min: priceInCents(min) !== null ? min : "",
    max: priceInCents(max) !== null ? max : "",
    stock: stock === "available" || stock === "soldout" ? stock : "all",
    sort: Object.hasOwn(catalogSorts, sort) ? (sort as CatalogSort) : "name",
    page: Number.isInteger(page) && page > 0 && page <= 1_000_000 ? page : 1,
  };
}

export function catalogParams(filters: CatalogFilters) {
  const params = new URLSearchParams();
  for (const { name, value } of filters.options)
    params.append("op." + name, value);
  if (filters.q) params.set("q", filters.q);
  if (filters.min) params.set("min", filters.min);
  if (filters.max) params.set("max", filters.max);
  if (filters.stock !== "all") params.set("stock", filters.stock);
  if (filters.sort !== "name") params.set("sort", filters.sort);
  if (filters.page > 1) params.set("page", String(filters.page));
  return params;
}
export function catalogUrl(
  filters: CatalogFilters = initialFilters,
  edit = false,
) {
  const path = filters.category
    ? "/categorias/" + encodeURIComponent(filters.category)
    : "/catalogo";
  const query = catalogParams(filters).toString();
  return path + (edit ? "/filtros" : "") + (query ? "?" + query : "");
}
export function productSlug(p: {
  name: string;
  product_id?: string;
  id?: string;
}) {
  return (
    p.name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 80) +
    "--" +
    (p.product_id ?? p.id)
  );
}
