import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { can, useApp } from "../../core/context";
import { money } from "../../core/format";
import { Empty, Loading, ProductArt, SearchBox } from "../../components";
import { foldSearch, matchesVariant } from "../../../shared/product-search";
import { remainingQuantity, type CartItem } from "../checkout/cart";
import type { CartVariant } from "../checkout/cart";

export type RegisterProduct = CartVariant & {
  minimum: number;
  active: number;
  offered: number;
  counted: number;
  category_id: string | null;
  barcode?: string | null;
};

export function RegisterCatalog({
  products,
  categories,
  loading,
  cart,
  add,
}: {
  products: RegisterProduct[];
  categories: { id: string; name: string }[];
  loading: boolean;
  cart: CartItem[];
  add: (variant: RegisterProduct) => void;
}) {
  const { user } = useApp();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const words = foldSearch(search.trim()).split(/\s+/),
    items = products.filter(
      (p) =>
        p.active &&
        p.offered !== 0 &&
        matchesVariant(words, p) &&
        (!category || p.category_id === category),
    );
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        document.querySelector<HTMLInputElement>(".pos-search input")?.focus();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
  return (
    <section className="pos-catalog">
      <div className="pos-search">
        <SearchBox
          value={search}
          onChange={setSearch}
          placeholder="Buscar nombre, SKU o código de barras (F2)…"
        />
      </div>
      <div className="category-filters">
        <button
          className={!category ? "active" : ""}
          aria-pressed={!category}
          onClick={() => setCategory("")}
        >
          Todos los productos
        </button>
        {categories?.map((c) => (
          <button
            key={c.id}
            className={category === c.id ? "active" : ""}
            aria-pressed={category === c.id}
            onClick={() => setCategory(c.id)}
          >
            {c.name}
          </button>
        ))}
      </div>
      {loading ? (
        <Loading />
      ) : items.length ? (
        <div className="pos-products">
          {items.map((p) => (
            <button
              className="pos-product"
              key={p.id}
              disabled={remainingQuantity(cart, p) === 0}
              onClick={() => add(p)}
            >
              <ProductArt product={p} />
              <div>
                <strong>{p.name}</strong>
                <small>{p.attributes}</small>
                <div>
                  <b>{money(p.price)}</b>
                  <span className={p.available <= p.minimum ? "low" : ""}>
                    {p.available <= 0
                      ? "Agotado"
                      : remainingQuantity(cart, p) === 0
                        ? "Máximo en la venta"
                        : p.counted === 0
                          ? "Sin conteo"
                          : remainingQuantity(cart, p) + " disponibles"}
                  </span>
                </div>
              </div>
              <span className="add-product">
                <Plus size={15} />
              </span>
            </button>
          ))}
        </div>
      ) : (
        <Empty
          title="No encontramos productos"
          description={
            can(user, "finance")
              ? "Prueba otra búsqueda o añade productos al catálogo."
              : "Prueba con el nombre, la variante o el SKU."
          }
        />
      )}
    </section>
  );
}
