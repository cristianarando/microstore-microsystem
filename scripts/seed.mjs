import { installDemoPhotos } from "./demo-photos.mjs";
import { installDemoOptions } from "./demo-variants.mjs";
import { randomBytes, randomUUID, scrypt } from "node:crypto";
import { openStore } from "../dist/server/index.js";
import { resolve } from "node:path";
// Demo data always goes into its own new local directory.
const dataDir = resolve("demo-data");
const demoPassword = randomBytes(24).toString("base64url");
const salt = randomBytes(16).toString("hex"),
  derived = await new Promise((resolveKey, rejectKey) =>
    scrypt(
      demoPassword,
      salt,
      32,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => (error ? rejectKey(error) : resolveKey(key)),
    ),
  ),
  password = `scrypt-32768-8-3$${salt}$${derived.toString("hex")}`;
const q = (value) => "'" + String(value).replaceAll("'", "''") + "'",
  time = new Date().toISOString();
const statements = [
  `INSERT INTO users VALUES('demo-owner','Gabriela Flores','demo@microstore.local',${q(password)},'OWNER',1,${q(time)})`,
  `INSERT INTO store_config(id,primary_color,name,whatsapp,address,hours,privacy,terms) VALUES(1,'#171717','Casa Norte','59170000000','Av. Montenegro, San Miguel, La Paz','Lun–Sáb · 09:00 a 19:00','Datos de demostración. En una instalación real, el comercio configura sus condiciones de privacidad.','Demostración local. Las solicitudes se confirman por el comercio; los pagos se verifican manualmente.')`,
  `INSERT INTO delivery_zones(id,name,fee,active) VALUES('zone-center','Zona Sur',1500,1)`,
  `INSERT INTO delivery_zones(id,name,fee,active) VALUES('zone-north','Centro de La Paz',2000,1)`,
];
for (const [id, name] of [
  ["clothing", "Ropa"],
  ["accessories", "Accesorios"],
  ["tech", "Tecnología"],
  ["home", "Hogar"],
])
  statements.push(`INSERT INTO categories VALUES(${q(id)},${q(name)})`);
const items = [
  ["Camiseta esencial", "clothing", 8900, 4200, 18, "S / Blanco"],
  ["Camiseta esencial", "clothing", 8900, 4200, 12, "M / Blanco"],
  ["Tote bag de algodón", "accessories", 6500, 2600, 8, "Natural"],
  ["Audífonos inalámbricos", "tech", 24900, 14500, 4, "Negro"],
  ["Botella térmica 500 ml", "home", 12000, 6500, 2, "Verde olivo"],
  ["Sudadera urbana", "clothing", 18900, 9500, 7, "M / Gris"],
  ["Gorra clásica", "accessories", 7500, 3200, 14, "Negro"],
  ["Taza de cerámica", "home", 5500, 2300, 0, "Arena"],
  ["Cable USB-C 1 m", "tech", 4500, 1800, 22, "Blanco"],
];
const ids = new Map();
for (const [
  index,
  [name, category, price, cost, stock, attributes],
] of items.entries()) {
  let product = ids.get(name);
  if (!product) {
    product = randomUUID();
    ids.set(name, product);
    statements.push(
      `INSERT INTO products(id,name,description,category_id,published,created_at) VALUES(${q(product)},${q(name)},'Una selección para acompañarte en tu día a día.',${q(category)},1,${q(time)})`,
    );
  }
  const variant = randomUUID();
  statements.push(
    `INSERT INTO variants(id,product_id,sku,attributes,price,minimum) VALUES(${q(variant)},${q(product)},${q("CN-" + String(index + 1).padStart(3, "0"))},${q(attributes)},${price},3)`,
    `INSERT INTO inventory(variant_id,on_hand,avg_cost) VALUES(${q(variant)},${stock},${cost})`,
  );
  if (stock)
    statements.push(
      `INSERT INTO inventory_movements(id,variant_id,delta,reserve_delta,type,source_id,reason,unit_cost,actor_id,created_at) VALUES(${q(randomUUID())},${q(variant)},${stock},0,'INITIAL',${q(product)},'Stock inicial de demostración',${cost},'demo-owner',${q(time)})`,
    );
}
statements.push(
  "INSERT INTO suppliers(id,name,phone,notes,active) VALUES('demo-supplier','Distribuidora Andina','70000000','Proveedor de demostración',1)",
);
const store = await openStore({ dataDir });
try {
  await store.env.DB.batch([
    store.env.DB.prepare("INSERT INTO transaction_guards SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM users) THEN 1 ELSE 0 END"),
    ...statements.map(sql => store.env.DB.prepare(sql)),
    store.env.DB.prepare("DELETE FROM transaction_guards"),
  ]);
  await installDemoPhotos(store.env);
  await installDemoOptions(store.env.DB);
  console.log("Created demo-data. To open the demo, set DATA_DIR=./demo-data and run pnpm start with your local .env.");
  console.log("Email: demo@microstore.local");
  console.log("Password (shown once): " + demoPassword);
} finally {
  await store.close();
}
