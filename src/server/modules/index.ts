import type { Hono } from "hono";
import type { AppEnv } from "../core/contracts";
import { authRoutes, accountRoutes } from "./auth";
import {
  catalogImportRoutes,
  productQueryRoutes,
  categoryRoutes,
  productRoutes,
  publicCategoryRoutes,
  publicProductRoutes,
} from "./catalog";
import { mediaRoutes } from "./media";
import {
  countingRoutes,
  inventoryStockRoutes,
  purchaseRoutes,
  stockCountRoutes,
  transferRoutes,
} from "./inventory";
import {
  adminOrderRoutes,
  orderEventRoutes,
  publicOrderRoutes,
  returnRoutes,
  orderTransitionRoutes,
  orderPaymentRoutes,
  refundRoutes,
} from "./orders";
import { heldTicketRoutes, posRoutes } from "./pos";
import { cashSessionRoutes, expenseRoutes } from "./cash";
import { customerRoutes } from "./customers";
import {
  branchRoutes,
  deliveryZoneRoutes,
  publicDeliveryZoneRoutes,
  publicStoreRoutes,
  storeConfigRoutes,
} from "./store";
import { teamRoutes } from "./team";
import { auditRoutes, exportRoutes, reportRoutes } from "./reporting";
import { operationsRoutes, VERSION } from "./operations";
import { seoRoutes, storefrontRoutes } from "./storefront";

export function registerModules(app: Hono<AppEnv>) {
  // Authentication & personal account security
  app.route("/api/v1/auth", authRoutes);
  app.route("/api/v1/account", accountRoutes);

  // Public storefront APIs
  app.route("/api/v1/public", publicStoreRoutes);
  app.route("/api/v1/public", publicCategoryRoutes);
  app.route("/api/v1/public", publicProductRoutes);
  app.route("/api/v1/public", publicDeliveryZoneRoutes);
  app.route("/api/v1/public", publicOrderRoutes);
  app.route("/api/v1/public", storefrontRoutes);

  // Operations (backup / integrity / restore)
  app.route("/api/v1", operationsRoutes);

  // Admin domain APIs (/api/v1/admin/*)
  app.route("/api/v1/admin", branchRoutes);
  app.route("/api/v1/admin", countingRoutes);
  app.route("/api/v1/admin", stockCountRoutes);
  app.route("/api/v1/admin", transferRoutes);
  app.route("/api/v1/admin", categoryRoutes);
  app.route("/api/v1/admin", productQueryRoutes);
  app.route("/api/v1/admin", productRoutes);
  app.route("/api/v1/admin", catalogImportRoutes);
  app.route("/api/v1/admin", inventoryStockRoutes);
  app.route("/api/v1/admin", purchaseRoutes);
  app.route("/api/v1/admin", cashSessionRoutes);
  app.route("/api/v1/admin", expenseRoutes);
  app.route("/api/v1/admin", teamRoutes);
  app.route("/api/v1/admin", auditRoutes);
  app.route("/api/v1/admin", reportRoutes);
  app.route("/api/v1/admin", exportRoutes);
  app.route("/api/v1/admin", customerRoutes);
  app.route("/api/v1/admin", storeConfigRoutes);
  app.route("/api/v1/admin", deliveryZoneRoutes);

  // Mixed / top-level authenticated operational routes
  app.route("/api/v1", orderEventRoutes);
  app.route("/api/v1", adminOrderRoutes);
  app.route("/api/v1", orderTransitionRoutes);
  app.route("/api/v1", orderPaymentRoutes);
  app.route("/api/v1", refundRoutes);
  app.route("/api/v1", heldTicketRoutes);
  app.route("/api/v1", posRoutes);
  app.route("/api/v1", returnRoutes);
  app.route("/api/v1", mediaRoutes);

  app.get("/api/v1/health", (c) => c.json({ ok: true, version: VERSION }));
  app.all("/api/*", (c) =>
    c.json({ code: "NOT_FOUND", detail: "Ruta no encontrada." }, 404),
  );

  // SEO & robots routes
  app.route("/", seoRoutes);
}
