import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { decode, encode } from "fast-png";

// Tile order in the demo photography atlas. Each entry identifies an original seed SKU.
const skus = [
  "CN-001",
  "CN-003",
  "CN-004",
  "CN-005",
  "CN-006",
  "CN-007",
  "CN-008",
  "CN-009",
];
export async function installDemoPhotos(env) {
  const demo = await env.DB.prepare(
    "SELECT id FROM users WHERE id='demo-owner' AND email='demo@microstore.local'",
  ).first();
  if (!demo)
    throw new Error("Demo photography requires the seeded demo installation.");
  const atlas = decode(
    await readFile(new URL("./fixtures/catalog-photos.png", import.meta.url)),
  );
  for (const [index, sku] of skus.entries()) {
    const product = await env.DB.prepare(
      "SELECT p.id FROM products p JOIN variants v ON v.product_id=p.id WHERE v.sku=? AND p.image_key IS NULL",
    )
      .bind(sku)
      .first();
    if (!product) continue;
    const x = Math.round(((index % 4) * atlas.width) / 4),
      y = Math.round((Math.floor(index / 4) * atlas.height) / 2);
    const width = Math.round((((index % 4) + 1) * atlas.width) / 4) - x;
    const height =
      Math.round(((Math.floor(index / 4) + 1) * atlas.height) / 2) - y;
    const stride = width * atlas.channels,
      data = new Uint8Array(stride * height);
    for (let row = 0; row < height; row++) {
      const start = ((y + row) * atlas.width + x) * atlas.channels;
      data.set(atlas.data.subarray(start, start + stride), row * stride);
    }
    const key = randomUUID() + ".png";
    await env.BUCKET.put(
      key,
      encode({ width, height, channels: atlas.channels, data }),
      { httpMetadata: { contentType: "image/png" } },
    );
    await env.DB.prepare(
      "UPDATE products SET image_key=?,version=version+1 WHERE id=? AND image_key IS NULL",
    )
      .bind(key, product.id)
      .run();
  }
}
