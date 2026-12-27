import { expect, it } from "vitest";
import { receiveStock } from "../src/server/modules/inventory/valuation";
import { one, sql } from "../src/server/core/db";
import { testStore } from "./helpers/store";

it("keeps weighted stock exact across half cents, unknown values and the full quantity range", async () => {
  const store = await testStore();
  const db = store.env.DB;
  try {
    await db.batch([
      sql(
        db,
        "INSERT INTO products(id,name,created_at) VALUES('p','Producto','2026-01-01')",
      ),
      sql(
        db,
        "INSERT INTO variants(id,product_id,sku,price) VALUES('v','p','CENT',1)",
      ),
      sql(db, "INSERT INTO inventory(variant_id) VALUES('v')"),
    ]);
    const cases: [number, number | null, number, number | null][] = [
      [1, 0, 1, 1],
      [2, 1, 1, 2],
      [1, 1, 2, 2],
      [1, 101, 1, 100],
      [0, null, 1, 875],
      [100, null, 1, 900],
      [100, 900, 1, null],
      [0, 900, 1, null],
      [999999999, 100000000, 1, 99999999],
      [500000001, 100000000, 499999999, 99999999],
      [499999999, 100000000, 500000001, 99999999],
    ];
    for (let i = 1; i <= 100; i++)
      cases.push([
        999999999 - i * 1234567,
        100000000 - i,
        i * 1234567 + 1,
        i * 1001,
      ]);
    for (const [stock, average, quantity, cost] of cases) {
      await sql(
        db,
        "UPDATE inventory SET on_hand=?,avg_cost=?",
        stock,
        average,
      ).run();
      await db.batch([
        ...receiveStock(db, "v", quantity, cost),
        sql(db, "DELETE FROM transaction_guards"),
      ]);
      const next = await one(
        db,
        "SELECT on_hand,avg_cost,typeof(avg_cost) AS storage FROM inventory",
      );
      const n = BigInt(stock + quantity);
      const expected =
        stock === 0
          ? cost
          : average === null || cost === null
            ? null
            : Number(
                (BigInt(stock) * BigInt(average) +
                  BigInt(quantity) * BigInt(cost) +
                  n / 2n) /
                  n,
              );
      expect(next).toEqual({
        on_hand: stock + quantity,
        avg_cost: expected,
        storage: expected === null ? "null" : "integer",
      });
    }
    expect(() => receiveStock(db, "v", 1, 0.5)).toThrow();
    expect(() => receiveStock(db, "v", 1, 100000001)).toThrow();
    await expect(db.batch(receiveStock(db, "v", 1, 100))).rejects.toThrow();
    expect((await one(db, "SELECT on_hand FROM inventory"))!.on_hand).toBe(
      1000000000,
    );
  } finally {
    await store.close();
  }
});
