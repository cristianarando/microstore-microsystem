import { Link } from "react-router-dom";
import {
  ArrowRight,
  ClipboardCheck,
  MapPin,
  MessageCircle,
  ShoppingBag,
} from "lucide-react";
import { catalogUrl, initialFilters, productSlug } from "../../../shared/catalog";
import { useApp } from "../../core/context";
import { money } from "../../core/format";
import { useData } from "../../core/hooks";
import { Empty, ErrorBox, Loading } from "../../components";
import { CategoryDirectory, Crumbs } from "./ShopFrame";
import { CatalogProducts } from "./CatalogProducts";
import { BranchMap } from "./BranchMap";
import type { Category, Selection } from "./shop-types";

export function HomePage() {
  const { data, error, loading } = useData<Selection>(
    "/public/selection?featured=1",
  );
  const feature = data?.items.find((p) => p.image_key && p.available > 0);
  return (
    <main className="market-wrap market-home">
      <section className={"market-hero" + (feature ? " with-photo" : "")}>
        <div>
          <h1>Lo nuevo en la tienda</h1>
          <Link
            to={catalogUrl({ ...initialFilters, sort: "newest" })}
            className="market-primary"
          >
            Explorar el catálogo <ArrowRight size={18} aria-hidden="true" />
          </Link>
          <Link to="/categorias" className="hero-categories">
            Ver categorías <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
        {feature && (
          <Link
            className="hero-feature"
            to={"/producto/" + productSlug(feature)}
            state={{ from: "/" }}
            aria-label={`Ver producto destacado: ${feature.name}, ${feature.variant_count > 1 ? "desde " : ""}${money(feature.price)}`}
          >
            <img
              src={"/api/v1/public/images/" + feature.image_key}
              alt={feature.name}
            />
            <span>
              {feature.name}{" "}
              <b>
                {feature.variant_count > 1 ? "Desde " : ""}
                {money(feature.price)}
              </b>
            </span>
          </Link>
        )}
      </section>
      <section className="home-selection">
        <div className="market-section-title">
          <h2>Destacados</h2>
          <Link to="/catalogo">
            Ver todos <ArrowRight size={15} />
          </Link>
        </div>
        {loading ? (
          <Loading />
        ) : error ? (
          <ErrorBox message={error} />
        ) : data?.items.length ? (
          <CatalogProducts items={data.items} featured />
        ) : (
          <Empty
            title="Aún no hay productos publicados"
            description="Vuelve más adelante para ver el catálogo."
          />
        )}
      </section>
    </main>
  );
}

export function DepartmentsPage({
  categories,
  loading,
  error,
}: {
  categories: Category[];
  loading: boolean;
  error: string;
}) {
  return (
    <main className="market-wrap market-page">
      <Crumbs current="Categorías" />
      <h1>Categorías</h1>
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox message={error} />
      ) : categories.length ? (
        <CategoryDirectory categories={categories} />
      ) : (
        <Empty
          title="Todavía no hay categorías"
          description="Puedes explorar todos los productos en el catálogo."
        />
      )}
      <Link className="market-back" to="/catalogo">
        Ver todo el catálogo <ArrowRight size={16} />
      </Link>
    </main>
  );
}

export function ShoppingHelpPage({ contact = false }: { contact?: boolean }) {
  const { store } = useApp();
  const phone = String(store?.whatsapp ?? "");
  const name = contact ? "Contacto" : "Cómo comprar";
  return (
    <main className="market-wrap market-page market-info">
      <Crumbs current={name} />
      <h1>{name}</h1>
      {contact ? (
        <div className="market-info-card">
          <h2>{store?.name ?? "La tienda"}</h2>
          {store?.address && (
            <p>
              <MapPin size={18} /> {store.address}
            </p>
          )}
          {store?.hours && <p>{store.hours}</p>}
          {store && (
            <BranchMap
              address={store.address}
              link={store.maps_url}
              embed={store.maps_embed}
            />
          )}
          {/^591[67]\d{7}$/.test(phone) ? (
            <a
              className="market-primary"
              href={"https://wa.me/" + phone}
              target="_blank"
              rel="noreferrer"
            >
              <MessageCircle size={17} /> Escribir por WhatsApp
            </a>
          ) : (
            <p>El comercio aún no publicó un número de WhatsApp.</p>
          )}
        </div>
      ) : (
        <>
          <ol className="buy-steps">
            {[
              {
                Icon: ShoppingBag,
                title: "Elige tus productos",
                text: "Busca por nombre o categoría, revisa la variante y añade a tu bolsa la cantidad que necesitas.",
              },
              {
                Icon: ClipboardCheck,
                title: "Registra tu solicitud",
                text: "En la bolsa, completa tu nombre, celular y modalidad de entrega. Revisa el total antes de confirmar.",
              },
              {
                Icon: MessageCircle,
                title: "Coordina con la tienda",
                text: "Abre WhatsApp desde la confirmación. La tienda verificará la disponibilidad y el pago. Guarda el enlace de seguimiento.",
              },
            ].map(({ Icon, title, text }) => (
              <li key={title}>
                <Icon size={23} />
                <div>
                  <h2>{title}</h2>
                  <p>{text}</p>
                </div>
              </li>
            ))}
          </ol>
          <Link to="/catalogo" className="market-primary">
            Ir al catálogo <ArrowRight size={16} />
          </Link>
          <Link to="/terminos" className="market-back">
            Consultar condiciones de compra y devolución
          </Link>
        </>
      )}
    </main>
  );
}
