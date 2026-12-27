import { Hono } from "hono";
import { productSlug } from "../../../shared/catalog";
import { type AppEnv } from "../../core/contracts";
import { one, rows } from "../../core/db";

export { productSlug };

const browsePaths = [
  "/",
  "/catalogo",
  "/categorias",
  "/como-comprar",
  "/contacto",
  "/terminos",
  "/privacidad",
];

const escape = (s: unknown) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

export const seoRoutes = new Hono<AppEnv>();

seoRoutes.get("/robots.txt", (c) =>
  c.text(
    `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /pos\nDisallow: /api/\nDisallow: /carrito\nDisallow: /pedido/\nDisallow: /recuperar\nSitemap: ${new URL(c.req.url).origin}/sitemap.xml\n`,
  ),
);

async function sitemapUrls(c: any, offset = 0) {
  const origin = new URL(c.req.url).origin,
    products = await rows(
      c.env.DB,
      "SELECT id,name FROM products WHERE COALESCE((SELECT catalog_enabled FROM store_config WHERE id=1),1)=1 AND published=1 AND archived=0 AND EXISTS(SELECT 1 FROM variants v JOIN catalog_availability a ON a.variant_id=v.id WHERE v.product_id=products.id AND v.active=1) ORDER BY id LIMIT 1000 OFFSET ?",
      offset,
    );
  return [
    ...(offset === 0 ? browsePaths : []),
    ...products.map((p) => "/producto/" + productSlug(p as any)),
  ]
    .map((path) => `<url><loc>${escape(origin + path)}</loc></url>`)
    .join("");
}

seoRoutes.get("/sitemap.xml", async (c) => {
  const count = await one(
      c.env.DB,
      "SELECT COUNT(*) AS total FROM products WHERE COALESCE((SELECT catalog_enabled FROM store_config WHERE id=1),1)=1 AND published=1 AND archived=0 AND EXISTS(SELECT 1 FROM variants v JOIN catalog_availability a ON a.variant_id=v.id WHERE v.product_id=products.id AND v.active=1)",
    ),
    origin = new URL(c.req.url).origin;
  c.header("Content-Type", "application/xml; charset=utf-8");
  c.header("Cache-Control", "public,max-age=900");
  if (count!.total > 1000)
    return c.body(
      '<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
        Array.from(
          { length: Math.ceil(count!.total / 1000) },
          (_, i) =>
            `<sitemap><loc>${escape(origin)}/sitemap-products/${i}.xml</loc></sitemap>`,
        ).join("") +
        "</sitemapindex>",
    );
  return c.body(
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      (await sitemapUrls(c)) +
      "</urlset>",
  );
});

seoRoutes.get("/sitemap-products/:page", async (c) => {
  const page = c.req.param("page");
  if (!/^\d{1,4}\.xml$/.test(page)) return c.notFound();
  c.header("Content-Type", "application/xml; charset=utf-8");
  return c.body(
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      (await sitemapUrls(c, Number(page.slice(0, -4)) * 1000)) +
      "</urlset>",
  );
});

export async function renderPublicHtml(c: any, response: Response) {
  if (response.status !== 200) return response;
  const path = c.req.path;
  if (
    !browsePaths.includes(path) &&
    !/^\/categorias\/[^/]+$/.test(path) &&
    !path.startsWith("/producto/")
  )
    return response;
  const config = await one(c.env.DB, "SELECT * FROM store_config WHERE id=1"),
    store = config?.name ?? "Microstore",
    origin = new URL(c.req.url).origin;
  if (config?.catalog_enabled === 0) return response;
  let title = store + " · Catálogo",
    description =
      "Explora nuestros productos y coordina tu compra por WhatsApp.",
    canonical = origin + (path === "/" ? "/" : path),
    markup = "",
    image = config?.logo_key
      ? origin + "/api/v1/public/images/" + config.logo_key
      : origin + "/icon.svg",
    structured: any = null;
  if (path.startsWith("/producto/")) {
    let slug: string;
    try {
      slug = decodeURIComponent(path.slice("/producto/".length));
    } catch {
      return new Response(null, { status: 400, headers: response.headers });
    }
    const id = slug.includes("--") ? slug.split("--").pop() : slug;
    const product = await one(
      c.env.DB,
      "SELECT * FROM products WHERE id=? AND published=1 AND archived=0 AND EXISTS(SELECT 1 FROM variants v JOIN catalog_availability a ON a.variant_id=v.id WHERE v.product_id=products.id AND v.active=1)",
      id,
    );
    if (!product) {
      const headers = new Headers(response.headers);
      headers.set("Content-Type", "text/html; charset=utf-8");
      headers.set("Cache-Control", "no-store");
      return new Response(
        '<!doctype html><html lang="es-BO"><title>Producto no encontrado</title><h1>Producto no encontrado</h1><a href="/catalogo">Volver al catálogo</a></html>',
        { status: 404, headers },
      );
    }
    const variants = await rows(
      c.env.DB,
      "SELECT v.sku,v.attributes,v.price,i.available AS available FROM variants v JOIN catalog_availability i ON i.variant_id=v.id WHERE product_id=? AND v.active=1 ORDER BY price",
      product.id,
    );
    canonical = origin + "/producto/" + productSlug(product as any);
    title = product.name + " · " + store;
    description =
      product.description ||
      "Consulta las variantes disponibles y coordina con " + store + ".";
    if (product.image_key)
      image = origin + "/api/v1/public/images/" + product.image_key;
    markup = `<main><a href="/catalogo">${escape(store)}</a><h1>${escape(product.name)}</h1><p>${escape(description)}</p><ul>${variants.map((v) => `<li>${escape(v.attributes)}: Bs ${(v.price / 100).toFixed(2)} · ${v.available > 0 ? "Disponible, por confirmar" : "Agotado"}</li>`).join("")}</ul><p>Disponibilidad y pago sujetos a confirmación manual del comercio.</p></main>`;
    structured = {
      "@context": "https://schema.org",
      "@type": "Product",
      name: product.name,
      description,
      image,
      url: canonical,
      offers: variants.map((v) => ({
        "@type": "Offer",
        sku: v.sku,
        price: (v.price / 100).toFixed(2),
        priceCurrency: "BOB",
        availability:
          "https://schema.org/" + (v.available > 0 ? "InStock" : "OutOfStock"),
        url: canonical,
      })),
    };
  } else if (path === "/categorias" || path.startsWith("/categorias/")) {
    const categories = await rows(
      c.env.DB,
      "SELECT id,name FROM categories WHERE EXISTS(SELECT 1 FROM products p WHERE p.category_id=categories.id AND p.published=1 AND p.archived=0 AND EXISTS(SELECT 1 FROM variants v JOIN catalog_availability a ON a.variant_id=v.id WHERE v.product_id=p.id AND v.active=1)) ORDER BY name",
    );
    const selected =
      categories.find(
        (item) => path === "/categorias/" + encodeURIComponent(item.id),
      ) ??
      (path.startsWith("/categorias/")
        ? await one(
            c.env.DB,
            "SELECT id,name FROM categories WHERE id=?",
            (() => {
              try {
                return decodeURIComponent(path.slice("/categorias/".length));
              } catch {
                return "";
              }
            })(),
          )
        : null);
    title = (selected?.name ?? "Categorías") + " · " + store;
    description = selected
      ? "Productos de " + selected.name + " en " + store
      : "Explora el catálogo de " + store + " por categoría.";
    markup = `<main><h1>${escape(selected?.name ?? "Categorías")}</h1><nav>${categories.map((item) => `<a href="/categorias/${encodeURIComponent(item.id)}">${escape(item.name)}</a>`).join(" ")}</nav></main>`;
  } else if (path === "/como-comprar" || path === "/contacto") {
    const heading = path === "/como-comprar" ? "Cómo comprar" : "Contacto";
    title = heading + " · " + store;
    description =
      path === "/como-comprar"
        ? "Elige los productos, registra tu solicitud y coordina con la tienda."
        : [store, config?.address, config?.hours].filter(Boolean).join(" · ");
    markup = `<main><h1>${heading}</h1><p>${escape(description)}</p><a href="/catalogo">Catálogo</a></main>`;
  } else if (path === "/privacidad" || path === "/terminos") {
    title =
      (path === "/privacidad"
        ? "Política de privacidad"
        : "Condiciones de compra") +
      " · " +
      store;
    description = path === "/privacidad" ? config?.privacy : config?.terms;
    markup = `<main><a href="/">${escape(store)}</a><h1>${escape(title)}</h1><p>${escape(description)}</p></main>`;
  } else {
    const products = await rows(
      c.env.DB,
      "SELECT p.id,p.name,MIN(v.price) AS price FROM products p JOIN variants v ON v.product_id=p.id JOIN catalog_availability a ON a.variant_id=v.id WHERE p.published=1 AND p.archived=0 AND v.active=1 GROUP BY p.id ORDER BY p.name LIMIT 24",
    );
    markup = `<main><h1>${escape(store)}</h1><p>${escape(description)}</p><nav>${products.map((p) => `<a href="/producto/${escape(productSlug(p as any))}">${escape(p.name)} · Bs ${(p.price / 100).toFixed(2)}</a>`).join(" ")}</nav></main>`;
  }
  let html = await response.text();
  const metaHead = `<link rel="canonical" href="${escape(canonical)}"/><meta property="og:type" content="${structured ? "product" : "website"}"/><meta property="og:title" content="${escape(title)}"/><meta property="og:description" content="${escape(description)}"/><meta property="og:image" content="${escape(image)}"/><meta property="og:url" content="${escape(canonical)}"/><meta property="og:locale" content="es_BO"/>${structured ? '<script type="application/ld+json">' + JSON.stringify(structured).replace(/</g, "\\u003c") + "</script>" : ""}</head>`;
  html = html
    .replace(/<title>.*?<\/title>/s, () => `<title>${escape(title)}</title>`)
    .replace(
      /<meta name="description"[^>]*\/>/,
      () => `<meta name="description" content="${escape(description)}"/>`,
    )
    .replace("</head>", () => metaHead)
    .replace('<div id="root"></div>', () => `<div id="root">${markup}</div>`);
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(html, { status: response.status, headers });
}
