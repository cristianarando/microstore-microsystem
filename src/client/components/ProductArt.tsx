import { Package } from "lucide-react";

export function ProductArt({
  product,
  small = false,
}: {
  product: any;
  small?: boolean;
}) {
  const colors = ["#e7e0d2", "#e0e7ec", "#e5dfeb", "#e1e8d7", "#ece2dc"];
  const color =
    colors[
      String(product.sku ?? product.name)
        .split("")
        .reduce((s, c) => s + c.charCodeAt(0), 0) % colors.length
    ];
  return product.image_key ? (
    <img
      className={"product-art " + (small ? "small" : "")}
      src={
        (location.pathname.startsWith("/admin") || location.pathname === "/pos"
          ? "/api/v1/admin/images/"
          : "/api/v1/public/images/") + product.image_key
      }
      alt={product.name}
      loading="lazy"
    />
  ) : (
    <div
      className={"product-art " + (small ? "small" : "")}
      style={{ background: color }}
    >
      <Package size={small ? 22 : 42} strokeWidth={1.2} />
      {!small && <span>{product.category ?? "Microstore"}</span>}
    </div>
  );
}
