import { expect, it } from "vitest";
import { testStore } from "./helpers/store";

it("serves a bounded first page and searches the full catalog without exposing internal stock costs", async () => {
  const store = await testStore();
  try {
    const db = store.env.DB;
    const product = db.prepare(
      "INSERT INTO products(id,name,category_id,published,created_at) VALUES(?,?,?,?,'2026-11-01')",
    );
    const variant = db.prepare(
      "INSERT INTO variants(id,product_id,sku,price) VALUES(?,?,?,500)",
    );
    const stock = db.prepare(
      "INSERT INTO inventory(variant_id,on_hand,avg_cost) VALUES(?,5,200)",
    );
    await db.prepare("INSERT INTO categories VALUES('sel','Especial')").run();
    for (let i = 0; i < 206; i++) {
      const id = String(i).padStart(3, "0");
      await db.batch([
        product.bind(
          id,
          "Producto " + id,
          i === 204 ? "sel" : null,
          i === 205 ? 0 : 1,
        ),
        variant.bind("v" + id, id, "SKU-" + id),
        stock.bind("v" + id),
      ]);
    }
    const get = async (query: string) =>
      (
        await store.fetch(
          new Request("http://localhost/api/v1/public/selection?" + query),
        )
      ).json();
    const first = await get("page=1");
    expect(first.items).toHaveLength(24);
    expect(first.has_more).toBe(true);
    expect(first.items[0]).not.toHaveProperty("avg_cost");
    expect((await get("page=2")).items[0].product_id).toBe("024");
    expect((await get("page=9")).items).toHaveLength(13);
    expect((await get("featured=1")).items).toHaveLength(8);
    expect(
      (await get("category=sel")).items.map(
        (p: { product_id: string }) => p.product_id,
      ),
    ).toEqual(["204"]);
    expect((await get("search=sku-204")).items[0].product_id).toBe("204");
    expect((await get("search=SKU-205")).items).toHaveLength(0);
    expect(first.total).toBe(205);
    expect((await get("page=200")).total).toBe(205);
    await db
      .prepare("UPDATE products SET name='Audífonos de estudio' WHERE id='204'")
      .run();
    await db
      .prepare("UPDATE inventory SET on_hand=0 WHERE variant_id='v204'")
      .run();
    await db
      .prepare(
        "INSERT INTO variants(id,product_id,sku,price,attributes) VALUES('special','204','AUDIO-2',900,'Azul')",
      )
      .run();
    await db
      .prepare("INSERT INTO inventory(variant_id,on_hand) VALUES('special',2)")
      .run();
    const matches = await get(
      "q=estudio+AUDIFONOS&stock=available&sort=price_desc",
    );
    expect(matches.total).toBe(1);
    expect(matches.items[0]).toMatchObject({
      product_id: "204",
      price: 900,
      available: 2,
    });
    expect((await get("q=audifonos&max=5.00&stock=available")).total).toBe(0);
    expect(
      (await get("q=audifonos&max=5&stock=soldout")).items[0],
    ).toMatchObject({ price: 500, available: 0 });
    expect((await get("sort=price_desc")).items[0].product_id).toBe("204");
    expect(
      (
        await store.fetch(
          new Request("http://localhost/api/v1/public/selection?min=12&max=5"),
        )
      ).status,
    ).toBe(422);
  } finally {
    await store.close();
  }
});
