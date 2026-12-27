import { Hono } from "hono";
import { z } from "zod";
import {
  nextOrderStatuses,
  returnsFromDelivery,
} from "../../../shared/order-lifecycle";
import { authorize, Problem, type AppEnv } from "../../core/contracts";
import { publishStoreEvent } from "../../core/events";
import {
  atomic,
  guard,
  history,
  movement,
  now,
  one,
  replay,
  rows,
  saleMovement,
  sql,
} from "../../core/db";
import { key } from "../../core/idempotency";
import { explainStockConflict, type StockQuantity } from "./pricing";

export const orderTransitionRoutes = new Hono<AppEnv>();

orderTransitionRoutes.post("/admin/orders/:id/transition", async (c) => {
  const user = c.get("user");
  authorize(user, "sales");
  const body = z
      .object({
        status: z.string(),
        version: z.number().int(),
        reason: z.string().max(500).default(""),
        stock_returned: z.boolean().optional(),
      })
      .parse(await c.req.json()),
    db = c.env.DB,
    id = c.req.param("id"),
    operation = key(c),
    scope = "order-transition:" + id;
  const cached = await replay(db, scope, operation, body);
  if (cached) return c.json(cached);
  const order = await one(db, "SELECT * FROM branch_orders WHERE id=?", id);
  if (!order) throw new Problem(404, "NOT_FOUND", "Pedido no encontrado.");
  if (
    !nextOrderStatuses(order.status, order.delivery_type).includes(body.status)
  )
    throw new Problem(
      409,
      "INVALID_TRANSITION",
      "Este cambio de estado no está permitido.",
    );
  if (body.status === "CANCELLED" && !body.reason.trim())
    throw new Problem(
      422,
      "REASON_REQUIRED",
      "Indica el motivo de la cancelación.",
    );
  if (returnsFromDelivery(order.status, body.status) && !body.stock_returned)
    throw new Problem(
      409,
      "STOCK_IN_TRANSIT",
      "Confirma la recepción de los productos en la tienda antes de cambiar el estado del reparto.",
    );
  const statements = [
    guard(
      db,
      "EXISTS(SELECT 1 FROM branch_orders WHERE id=? AND version=? AND status=?)",
      id,
      body.version,
      order.status,
    ),
  ];
  if (body.status === "CONFIRMED") {
    const valid = `EXISTS(SELECT 1 FROM store_config WHERE id=1
      AND (payment_cash OR payment_transfer OR payment_qr)
      AND julianday(?) + pending_expiry_hours/24.0 > julianday('now'))`;
    if (!(await one(db,"SELECT "+valid+" AS allowed",order.created_at))?.allowed)
      throw new Problem(409, "CONFIRMATION_CLOSED", "La solicitud venció o no hay medios de cobro habilitados.");
    statements.push(guard(db,valid,order.created_at));
  }
  if (body.status === "FULFILLED") {
    statements.push(
      guard(
        db,
        "EXISTS(SELECT 1 FROM branch_payments WHERE order_id=? AND amount=?)",
        id,
        order.total,
      ),
    );
  }
  const items = await rows<StockQuantity & { id: string; counted: number }>(
    db,
    "SELECT id,variant_id,quantity,counted FROM order_items WHERE order_id=?",
    id,
  );
  for (const item of items) {
    if (body.status === "CONFIRMED")
      statements.push(
        guard(
          db,
          "EXISTS(SELECT 1 FROM variants v JOIN products p ON p.id=v.product_id WHERE v.id=? AND v.active=1 AND p.archived=0)",
          item.variant_id,
        ),
        guard(
          db,
          "EXISTS(SELECT 1 FROM branch_inventory WHERE variant_id=? AND available>=?)",
          item.variant_id,
          item.quantity,
        ),
      );
    if (body.status === "FULFILLED")
      statements.push(guard(db, "EXISTS(SELECT 1 FROM branch_inventory WHERE variant_id=? AND (avg_cost IS NULL OR typeof(avg_cost)='integer'))",item.variant_id));
    if (!item.counted) {
      if (body.status === "FULFILLED")
        statements.push(
          sql(
            db,
            "UPDATE order_items SET unit_cost=(SELECT avg_cost FROM branch_inventory WHERE variant_id=?) WHERE id=?",
            item.variant_id,
            item.id,
          ),
        );
      continue;
    }
    if (body.status === "CONFIRMED")
      statements.push(
        sql(
          db,
          "UPDATE inventory SET reserved=reserved+? WHERE variant_id=? AND branch_id=active_branch()",
          item.quantity,
          item.variant_id,
        ),
        movement(
          db,
          item.variant_id,
          0,
          item.quantity,
          "RESERVE",
          id,
          "Pedido confirmado",
          user.id,
        ),
      );
    if (body.status === "CANCELLED" && order.status !== "PENDING_CONFIRMATION")
      statements.push(
        sql(
          db,
          "UPDATE inventory SET reserved=reserved-? WHERE variant_id=? AND branch_id=active_branch()",
          item.quantity,
          item.variant_id,
        ),
        movement(
          db,
          item.variant_id,
          0,
          -item.quantity,
          "RELEASE",
          id,
          body.reason,
          user.id,
        ),
      );
    if (body.status === "FULFILLED")
      statements.push(
        sql(
          db,
          "UPDATE order_items SET unit_cost=(SELECT avg_cost FROM branch_inventory WHERE variant_id=?) WHERE id=?",
          item.variant_id,
          item.id,
        ),
        sql(
          db,
          "UPDATE inventory SET on_hand=on_hand-?,reserved=reserved-? WHERE variant_id=? AND branch_id=active_branch()",
          item.quantity,
          item.quantity,
          item.variant_id,
        ),
        saleMovement(
          db,
          item.variant_id,
          item.quantity,
          item.quantity,
          id,
          user.id,
        ),
      );
  }
  statements.push(
    sql(
      db,
      "UPDATE orders SET status=?,version=version+1,fulfilled_at=CASE WHEN ?='FULFILLED' THEN ? ELSE fulfilled_at END WHERE id=?",
      body.status,
      body.status,
      now(),
      id,
    ),
    history(db, id, order.status, body.status, user.id, body.reason),
  );
  const result = await atomic(
    db,
    scope,
    operation,
    body,
    { ok: true, status: body.status },
    statements,
    user,
    c.get("requestId"),
    id,
  ).catch(async (error) => {
    if (
      body.status !== "CONFIRMED" ||
      !(error instanceof Problem) ||
      error.code !== "TRANSACTION_CONFLICT"
    )
      throw error;
    const latest = await one(
      db,
      "SELECT status,version FROM branch_orders WHERE id=?",
      id,
    );
    if (
      !latest ||
      latest.status !== order.status ||
      latest.version !== body.version
    )
      throw new Problem(
        409,
        "ORDER_CHANGED",
        "El pedido cambió. Actualiza el detalle para ver su estado actual.",
      );
    return explainStockConflict(error, db, items, "reserve");
  });
  publishStoreEvent(db, {
    type: "order.updated",
    orderId: id,
    status: body.status,
  });
  return c.json(result);
});
