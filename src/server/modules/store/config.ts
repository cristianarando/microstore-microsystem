import { Hono } from "hono";
import { z } from "zod";
import { mapLocation } from "../../../shared/branch-map";
import { normalizeMerchantWhatsapp } from "../../../shared/phone";
import { authorize, Problem, text, type AppEnv } from "../../core/contracts";
import { atomic, guard, one, replay, rows, sql } from "../../core/db";
import { key } from "../../core/idempotency";

export const publicStoreRoutes = new Hono<AppEnv>();
export const storeConfigRoutes = new Hono<AppEnv>();

publicStoreRoutes.get("/store", async (c) =>
  c.json({
    ...((await one(
      c.env.DB,
      "SELECT name,whatsapp,address,maps_url,maps_embed,hours,currency,primary_color,logo_key,qr_key,privacy,terms,(catalog_enabled AND orders_enabled AND pickup_enabled) AS pickup_enabled,(catalog_enabled AND orders_enabled AND delivery_enabled) AS delivery_enabled,payment_cash,payment_transfer,payment_qr,maintenance_mode,catalog_enabled,(catalog_enabled AND orders_enabled) AS orders_enabled,pos_enabled FROM store_config WHERE id=1",
    )) ?? { name: "Microstore", currency: "BOB" }),
    branches: await rows(
      c.env.DB,
      "SELECT id,name,address,hours,whatsapp,maps_url,maps_embed,pickup_enabled,delivery_enabled FROM branches WHERE active=1 ORDER BY name",
    ),
  }),
);

storeConfigRoutes.get("/config", async (c) => {
  authorize(c.get("user"), "finance");
  return c.json(await one(c.env.DB, "SELECT * FROM store_config WHERE id=1"));
});

storeConfigRoutes.patch("/config", async (c) => {
  const user = c.get("user");
  authorize(user, "owner");
  const body = z
    .object({
      name: text,
      whatsapp: z.string().transform((value, ctx) => {
        const normalized = normalizeMerchantWhatsapp(value);
        if (!normalized) {
          ctx.addIssue({
            code: "custom",
            message: "Usa 591 y ocho dígitos de celular.",
          });
          return z.NEVER;
        }
        return normalized;
      }),
      address: z.string().max(500),
      maps_url: z
        .string()
        .max(4096)
        .transform((v, ctx) => {
          const url = mapLocation(v, false);
          if (url === null)
            ctx.addIssue({
              code: "custom",
              message: "Introduce un enlace válido de Google Maps.",
            });
          return url;
        })
        .optional(),
      maps_embed: z
        .string()
        .max(8192)
        .transform((v, ctx) => {
          const url = mapLocation(v, true);
          if (url === null)
            ctx.addIssue({
              code: "custom",
              message:
                "Copia el código de Google Maps desde Compartir → Insertar un mapa.",
            });
          return url;
        })
        .optional(),
      hours: z.string().max(500),
      privacy: z.string().max(5000),
      terms: z.string().max(5000),
      primary_color: z.enum([
        "#171717",
        "#23634c",
        "#245d85",
        "#6c4b80",
        "#8a5339",
      ]),
      catalog_enabled: z.boolean().optional(),
      orders_enabled: z.boolean().optional(),
      pos_enabled: z.boolean().optional(),
      pickup_enabled: z.boolean().optional(),
      delivery_enabled: z.boolean().optional(),
      payment_cash: z.boolean().optional(),
      payment_transfer: z.boolean().optional(),
      payment_qr: z.boolean().optional(),
      maintenance_mode: z.boolean().optional(),
      pending_expiry_hours: z.number().int().min(1).max(720).optional(),
      version: z.number().int(),
    })
    .parse(await c.req.json());
  const operation = key(c);
  const cached = await replay(c.env.DB,"config",operation,body);
  if (cached) return c.json(cached);
  const current = await one(c.env.DB,"SELECT * FROM store_config WHERE id=1");
  const enabled = { ...current, ...body };
  if (!(enabled.payment_cash || enabled.payment_transfer || enabled.payment_qr))
    throw new Problem(422, "PAYMENT_REQUIRED", "Mantén al menos un medio de cobro para poder liquidar pedidos. Puedes pausar los pedidos online o el punto de venta.");
  return c.json(
    await atomic(
      c.env.DB,
      "config",
      operation,
      body,
      { ok: true },
      [
        guard(
          c.env.DB,
          "EXISTS(SELECT 1 FROM store_config WHERE id=1 AND version=?)",
          body.version,
        ),
        sql(
          c.env.DB,
          "UPDATE store_config SET name=?,whatsapp=?,address=?,maps_url=COALESCE(?,maps_url),maps_embed=COALESCE(?,maps_embed),hours=?,privacy=?,terms=?,primary_color=?,catalog_enabled=COALESCE(?,catalog_enabled),orders_enabled=CASE WHEN COALESCE(?,catalog_enabled)=1 THEN COALESCE(?,orders_enabled) ELSE 0 END,pos_enabled=COALESCE(?,pos_enabled),pickup_enabled=COALESCE(?,pickup_enabled),delivery_enabled=COALESCE(?,delivery_enabled),payment_cash=COALESCE(?,payment_cash),payment_transfer=COALESCE(?,payment_transfer),payment_qr=COALESCE(?,payment_qr),maintenance_mode=COALESCE(?,maintenance_mode),pending_expiry_hours=COALESCE(?,pending_expiry_hours),version=version+1 WHERE id=1",
          body.name,
          body.whatsapp,
          body.address,
          body.maps_url ?? null,
          body.maps_embed ?? null,
          body.hours,
          body.privacy,
          body.terms,
          body.primary_color,
          ...[
            body.catalog_enabled,
            body.catalog_enabled,
            body.orders_enabled,
            body.pos_enabled,
            body.pickup_enabled,
            body.delivery_enabled,
            body.payment_cash,
            body.payment_transfer,
            body.payment_qr,
            body.maintenance_mode,
          ].map((v) => (v === undefined ? null : v ? 1 : 0)),
          body.pending_expiry_hours ?? null,
        ),
      ],
      user,
      c.get("requestId"),
      "store",
    ),
  );
});
