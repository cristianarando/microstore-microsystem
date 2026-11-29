import { combinationKey, variantLabel } from "../src/shared/variant-options.ts";

// Add named options only to the original, unedited sample variants.
export async function installDemoOptions(db) {
  for (const [sku, name, original, choices] of [
    [
      "CN-001",
      "Camiseta esencial",
      "S / Blanco",
      [
        ["Talla", "S"],
        ["Color", "Blanco"],
      ],
    ],
    [
      "CN-002",
      "Camiseta esencial",
      "M / Blanco",
      [
        ["Talla", "M"],
        ["Color", "Blanco"],
      ],
    ],
    [
      "CN-005",
      "Botella térmica 500 ml",
      "Verde olivo",
      [
        ["Capacidad", "500 ml"],
        ["Color", "Verde olivo"],
      ],
    ],
  ]) {
    const options = choices.map(([name, value]) => ({ name, value }));
    await db
      .prepare(
        `UPDATE variants SET attributes=?,options_json=?,option_key=?,version=version+1
      WHERE sku=? AND attributes=? AND options_json IS NULL
      AND product_id IN (SELECT id FROM products WHERE name=?)
      AND EXISTS (SELECT 1 FROM users WHERE id='demo-owner' AND email='demo@microstore.local')`,
      )
      .bind(
        variantLabel(options),
        JSON.stringify(options),
        combinationKey(options),
        sku,
        original,
        name,
      )
      .run();
  }
}
