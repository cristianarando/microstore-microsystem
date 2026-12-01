import { useApp } from "../../core/context";
import { useState } from "react";
import {
  Link,
  useLocation,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { priceInCents, readFilters } from "../../../shared/catalog";
import { money } from "../../core/format";
import { useData } from "../../core/hooks";
import { ErrorBox, Loading, ProductArt } from "../../components";
import { useShopTitle } from "./use-shop-title";
import { VariantChooser } from "./VariantChooser";
import { PurchaseControls } from "./PurchaseControls";
import type { CartItem } from "../checkout/cart";
import type { Offer, Variant } from "./shop-types";
import { BackToCatalog, Crumbs, StockBadge } from "./ShopFrame";

export function ProductPage({
  cart,
  onAdd,
}: {
  cart: CartItem[];
  onAdd: (variant: Variant, quantity: number) => boolean;
}) {
  const { store } = useApp();
  const { slug = "" } = useParams(),
    location = useLocation();
  const id = slug.split("--").at(-1) ?? slug;
  const {
    data: fetched,
    error,
    loading,
  } = useData<Variant[]>("/public/product/" + encodeURIComponent(id));
  const [offers, setOffers] = useState<Record<string, Offer>>({});
  const data = fetched?.map((v) =>
    offers[v.id] ? { ...v, ...offers[v.id] } : v,
  );
  const from = location.state?.from;
  const back =
    typeof from === "string" &&
    /^\/(?:catalogo|categorias)(?:[/?]|$)/.test(from)
      ? from
      : "/catalogo";
  const filters = readFilters(
    new URL(back, window.location.origin).searchParams,
  );
  const min = priceInCents(filters.min) ?? 0,
    max = priceInCents(filters.max) ?? Infinity;
  const [query, setQuery] = useSearchParams();
  function selectVariant(variantId: string) {
    setQuery(
      { variante: variantId },
      { replace: true, state: location.state, preventScrollReset: true },
    );
  }
  const picked = query.get("variante");
  const relevant = data?.filter((v) => v.price >= min && v.price <= max);
  const variant =
    data?.find((v) => v.id === picked) ??
    relevant?.find((v) => v.sku.toLowerCase() === filters.q.toLowerCase()) ??
    relevant
      ?.filter((v) => v.available > 0)
      .sort((a, b) => a.price - b.price)[0] ??
    relevant?.slice().sort((a, b) => a.price - b.price)[0] ??
    data?.find((v) => v.available > 0) ??
    data?.[0];
  useShopTitle(variant?.name ?? "Producto");
  return (
    <main
      className="market-wrap market-page"
      aria-label={variant?.name ?? "Producto"}
    >
      <Crumbs
        current={variant?.name ?? "Producto"}
        parent={{ label: "Catálogo", to: back }}
      />
      {loading ? (
        <Loading />
      ) : error || !variant ? (
        <>
          <h1>Producto no disponible</h1>
          <ErrorBox message={error} />
        </>
      ) : (
        <div className="market-detail">
          <div className="detail-art">
            <ProductArt product={variant} />
          </div>
          <section>
            <StockBadge available={variant.available} />
            <h1>{variant.name}</h1>
            <strong className="detail-price">{money(variant.price)}</strong>
            {!!variant.description && <p>{variant.description}</p>}
            <VariantChooser
              variants={data ?? []}
              selected={variant}
              onSelect={selectVariant}
            />
            {store?.orders_enabled !== 0 && (
              <PurchaseControls
                variant={variant}
                cart={cart}
                onAdd={onAdd}
                onOfferChange={(offer) => {
                  if (
                    offer.price === variant.price &&
                    offer.available === variant.available
                  )
                    return;
                  selectVariant(variant.id);
                  setOffers((previous) => ({ ...previous, [offer.id]: offer }));
                }}
              />
            )}
            <Link className="market-back" to="/como-comprar">
              Cómo comprar
            </Link>
          </section>
        </div>
      )}
      <BackToCatalog to={back} />
    </main>
  );
}
