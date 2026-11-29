import { ArrowRight } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { productSlug } from "../../../shared/catalog";
import { money } from "../../core/format";
import { ProductArt } from "../../components";
import { StockBadge } from "./ShopFrame";
import { ProductCollection } from "./ProductCollection";
import type { Product } from "./shop-types";

export function CatalogProducts({
  items,
  featured = false,
}: {
  items: Product[];
  featured?: boolean;
}) {
  const location = useLocation();
  return (
    <ProductCollection carousel={featured}>
      {items.map((p) => (
        <Link
          key={p.product_id}
          to={
            "/producto/" +
            productSlug(p) +
            (location.search && p.preferred_variant
              ? "?variante=" + encodeURIComponent(p.preferred_variant)
              : "")
          }
          state={{ from: location.pathname + location.search }}
          className="store-product market-card"
        >
          <div className="market-product-art">
            <ProductArt product={p} />
            <StockBadge available={p.available} />
          </div>
          <div className="market-card-body">
            <small>{p.category ?? "Producto"}</small>
            <strong>{p.name}</strong>
            <span className="market-price">
              {p.variant_count > 1 && <small>Desde </small>}
              {money(p.price)}
            </span>
            <span className="store-product-action">
              {p.variant_count > 1 ? "Ver variantes" : "Ver producto"}
              <ArrowRight size={15} />
            </span>
          </div>
        </Link>
      ))}
    </ProductCollection>
  );
}
