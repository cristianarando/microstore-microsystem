import type { Database } from "../../../runtime/contracts";
import { Problem } from "../../core/contracts";
import { one } from "../../core/db";

type StockAction = "request" | "reserve" | "sell" | "quote";
export type StockQuantity = { variant_id: string; quantity: number };

function stockShortage(
  name: string,
  attributes: string,
  available: number,
  action: StockAction,
) {
  const outcome = {
    request: "La solicitud no se registró. Revisa tu bolsa.",
    reserve:
      "El pedido sigue por confirmar. Coordina una alternativa con el cliente.",
    sell: "No se registró la venta ni el cobro. Revisa la venta actual.",
    quote: "Revisa la cantidad o elige otra variante.",
  }[action];
  const balance =
    available === 0
      ? "Se agotaron las unidades disponibles."
      : `Disponibles ahora: ${available}.`;
  const label = [name, attributes].filter(Boolean).join(" · ");
  return new Problem(
    409,
    "INVENTORY_INSUFFICIENT",
    `${label}. ${balance} ${outcome}`,
  );
}

// A second writer can consume stock after validation. Diagnose only a rolled-back write.
export async function explainStockConflict(
  error: unknown,
  db: Database,
  items: StockQuantity[],
  action: StockAction,
): Promise<never> {
  if (error instanceof Problem && error.code === "TRANSACTION_CONFLICT") {
    for (const item of items) {
      const line = await one(
        db,
        `SELECT p.name,v.attributes,i.available AS available FROM branch_inventory i
         JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id WHERE i.variant_id=?`,
        item.variant_id,
      );
      if (line && line.available < item.quantity)
        throw stockShortage(
          line.name,
          line.attributes,
          line.available,
          action,
        );
    }
  }
  throw error;
}

export async function cartLines(
  db: Database,
  items: { variant_id: string; quantity: number; expected_price: number }[],
  action: "sell" | "request" | "quote",
) {
  const lines: Array<{
    id: string;
    product_id: string;
    name: string;
    sku: string;
    attributes: string;
    price: number;
    quantity: number;
    version: number;
    product_version: number;
    counted: number;
    avg_cost: number | null;
  }> = [];
  for (const item of items) {
    const variant = await one(
      db,
      `SELECT v.*,p.name,p.published,p.archived,p.version AS product_version,i.available,p.counted,i.avg_cost FROM variants v JOIN products p ON p.id=v.product_id JOIN branch_inventory i ON i.variant_id=v.id WHERE v.id=?`,
      item.variant_id,
    );
    if (
      !variant ||
      !variant.active ||
      variant.archived ||
      (action !== "sell" && !variant.published)
    )
      throw new Problem(
        409,
        "PRODUCT_UNAVAILABLE",
        "Un producto ya no está disponible.",
      );
    if (action === "sell" && variant.avg_cost != null && !Number.isSafeInteger(variant.avg_cost))
      throw new Problem(409,"COST_REVIEW","El propietario debe conciliar el costo del producto en Inventario.");
    if (variant.price !== item.expected_price)
      throw new Problem(
        409,
        "PRICE_CHANGED",
        "Cambió el precio de un producto. Actualiza el catálogo y revisa tu carrito.",
      );
    if (variant.available < item.quantity)
      throw stockShortage(
        variant.name,
        variant.attributes,
        variant.available,
        action,
      );
    lines.push({
      ...variant,
      quantity: item.quantity,
    } as (typeof lines)[number]);
  }
  return lines;
}

export const orderCode = () =>
  `MS-${new Date().toLocaleDateString("en-CA", { timeZone: "America/La_Paz" }).replaceAll("-", "")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
