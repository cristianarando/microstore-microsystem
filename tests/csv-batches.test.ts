import { expect, it } from "vitest";
import {
  csvBatches,
  openCsv,
  mapCsv,
} from "../src/client/features/catalog/catalog-csv";

it("previews 20,000 variants without dividing groups across transactions", () => {
  const lines = Array.from(
    { length: 20000 },
    (_, i) =>
      "Producto," + i + ",1.50," + ([499, 1000].includes(i) ? "pair" : ""),
  );
  const result = mapCsv(
    openCsv("nombre,sku,precio_bs,grupo\n" + lines.join("\n")),
    "create",
  );
  expect(result.errors).toEqual([]);
  const batches = csvBatches(result.rows);
  expect(batches.every((b) => b.length <= 500)).toBe(true);
  expect(batches[1].filter((r) => r.product_group === "pair")).toHaveLength(2);
  expect(new Set(batches.flat().map((r) => r.sku)).size).toBe(20000);
  expect(() => csvBatches([...result.rows, { sku: "0" }])).toThrow(
    "SKU duplicado",
  );
});
it("preserves formatting and literal quotation marks in spreadsheet-safe exports", () => {
  const result = mapCsv(
    openCsv(
      "nombre,sku,precio_bs\n\"Café, doble\",00042,1.50\nProducto,''autor,1.00\nProducto,'=literal,1.00",
    ),
    "create",
  );
  expect(result.errors).toEqual([]);
  expect(result.rows.map((row) => row.sku)).toEqual([
    "00042",
    "'autor",
    "=literal",
  ]);
  expect(result.rows[0].name).toEqual("Café, doble");
});
