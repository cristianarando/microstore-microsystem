import { partialRefund } from "../../../shared/returns";
import { cartLines, orderCode } from "./pricing";
import { Hono } from "hono";
import { z } from "zod";
import { authorize, cents, id as identifier, method, Problem, type AppEnv } from "../../core/contracts";
import { atomic, cashMovement, guard, history, saleMovement, openCash, movement, now, one, openCashForOutflow, replay, sql, uid } from "../../core/db";
import { key } from "../../core/idempotency";

export const returnRoutes = new Hono<AppEnv>();

returnRoutes.post("/admin/orders/:id/returns", async (c) => {
  const user = c.get("user");
  authorize(user, "finance");
  const body = z
      .object({
        item_id: z.string(),
        exchange: z
          .object({
            variant_id: identifier,
            expected_price: cents,
            expected_difference: z.number().int(),
            reference: z.string().trim().max(100).optional(),
            note: z.string().max(500).optional(),
            method,
            verified: z.literal(true),
          })
          .optional(),
        quantity: z.number().int().min(1).max(10000),
        restock: z.boolean(),
        reason: z.string().min(3).max(500),
      })
      .parse(await c.req.json()),
    db = c.env.DB,
    orderId = c.req.param("id"),
    scope = "return:" + orderId,
    operation = key(c);
  const cached = await replay(db, scope, operation, body);
  if (cached) return c.json(cached);
  const item = await one(
    db,
    "SELECT i.*,o.customer_name,o.customer_id,o.customer_phone,p.counted AS counting_now FROM order_items i JOIN branch_orders o ON o.id=i.order_id JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id WHERE i.id=? AND i.order_id=? AND o.status='FULFILLED'",
    body.item_id,
    orderId,
  );
  if (!item || item.returned + body.quantity > item.quantity)
    throw new Problem(
      409,
      "RETURN_INVALID",
      "Selecciona una línea de una venta entregada.",
    );
  const id = uid(),
    amount = partialRefund(
      item.quantity * item.unit_price - item.line_discount,
      item.quantity,
      item.returned,
      body.quantity,
    );
  const statements = [
    guard(
      db,
      "EXISTS(SELECT 1 FROM branch_inventory WHERE variant_id=? AND counted=?)",
      item.variant_id,
      item.counting_now,
    ),
    guard(
      db,
      "EXISTS(SELECT 1 FROM order_items WHERE id=? AND returned=?)",
      item.id,
      item.returned,
    ),
    sql(
      db,
      "UPDATE order_items SET returned=returned+? WHERE id=?",
      body.quantity,
      item.id,
    ),
    sql(
      db,
      "INSERT INTO returns VALUES(?,?,?,?,?,?,?,?,?)",
      id,
      orderId,
      item.id,
      body.quantity,
      body.restock && item.counted && item.counting_now ? 1 : 0,
      amount,
      body.reason,
      user.id,
      now(),
    ),
  ];
  if (body.restock && item.counted && item.counting_now)
    statements.push(
      sql(
        db,
        "UPDATE inventory SET avg_cost=CASE WHEN on_hand=0 THEN ? WHEN avg_cost IS NULL OR ? IS NULL THEN NULL ELSE CAST(((on_hand*avg_cost+?*?)*2+on_hand+?)/(2*(on_hand+?)) AS INTEGER) END,on_hand=on_hand+? WHERE variant_id=? AND branch_id=active_branch()",
        item.unit_cost,
        item.unit_cost,
        body.quantity,
        item.unit_cost,
        body.quantity,
        body.quantity,
        body.quantity,
        item.variant_id,
      ),
      movement(
        db,
        item.variant_id,
        body.quantity,
        0,
        "RETURN_IN",
        id,
        body.reason,
        user.id,
        item.unit_cost,
      ),
    );
  let replacementId: string | undefined;
  if (body.exchange) {
    const exchange = body.exchange;
    if (exchange.variant_id === item.variant_id)
      throw new Problem(
        422,
        "SAME_VARIANT",
        "Elige otra variante para el cambio.",
      );
    const [line] = await cartLines(
      db,
      [
        {
          variant_id: exchange.variant_id,
          quantity: body.quantity,
          expected_price: exchange.expected_price,
        },
      ],
      "sell",
    );
    const value = line.price * body.quantity,
      difference = value - amount;
    if (difference !== exchange.expected_difference)
      throw new Problem(
        409,
        "EXCHANGE_CHANGED",
        "Revisa la diferencia del cambio.",
      );
    const session = await openCash(db, user.id),
      replacement = uid(),
      code = orderCode(),
      time = now();
    replacementId = replacement;
    const flag = {
      CASH: "payment_cash",
      BANK_QR: "payment_qr",
      BANK_TRANSFER: "payment_transfer",
    }[exchange.method];
    statements.push(
      guard(
        db,
        "EXISTS(SELECT 1 FROM store_config WHERE pos_enabled=1 AND (?<=0 OR " +
          flag +
          "=1))",
        difference,
      ),
      guard(
        db,
        "EXISTS(SELECT 1 FROM branch_cash_sessions WHERE id=? AND closed_at IS NULL)",
        session.id,
      ),
      guard(
        db,
        "EXISTS(SELECT 1 FROM branch_inventory i JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id WHERE v.id=? AND v.version=? AND p.version=? AND i.available>=?)",
        line.id,
        line.version,
        line.product_version,
        body.quantity,
      ),
      sql(
        db,
        "INSERT INTO orders(id,branch_id,session_id,code,channel,status,delivery_type,total,actor_id,created_at,fulfilled_at,customer_id,customer_name,customer_phone) VALUES(?,active_branch(),?,?,'POS','FULFILLED','PICKUP',?,?,?,?,?,?,?)",
        replacement,
        session.id,
        code,
        value,
        user.id,
        time,
        time,
        item.customer_id,
        item.customer_name,
        item.customer_phone,
      ),
      sql(
        db,
        "INSERT INTO order_items(id,order_id,variant_id,name,sku,attributes,quantity,unit_price,unit_cost,counted) SELECT ?,?,?,?,?,?,?,?,avg_cost,counted FROM branch_inventory WHERE variant_id=?",
        uid(),
        replacement,
        line.id,
        line.name,
        line.sku,
        line.attributes,
        body.quantity,
        line.price,
        line.id,
      ),
      sql(
        db,
        "INSERT INTO exchanges VALUES(?,?,?)",
        id,
        replacement,
        Math.min(value, amount),
      ),
      history(
        db,
        replacement,
        null,
        "FULFILLED",
        user.id,
        "Cambio del ticket original",
      ),
    );
    if (line.counted)
      statements.push(
        sql(
          db,
          "UPDATE inventory SET on_hand=on_hand-? WHERE variant_id=? AND branch_id=active_branch()",
          body.quantity,
          line.id,
        ),
        saleMovement(db, line.id, body.quantity, 0, replacement, user.id),
      );
    if (difference > 0)
      statements.push(
        sql(
          db,
          "INSERT INTO payments VALUES(?,?,?,?,?,?,?)",
          uid(),
          replacement,
          exchange.method,
          difference,
          exchange.reference || null,
          user.id,
          time,
        ),
      );
    if (difference < 0) {
      const refundId = uid();
      statements.push(
        sql(
          db,
          "INSERT INTO refunds VALUES(?,?,NULL,?,?,?,?)",
          refundId,
          id,
          -difference,
          exchange.method,
          user.id,
          time,
        ),
      );
      statements.push(sql(db, "INSERT INTO refund_details VALUES(?,?,?)", refundId, exchange.reference || null, exchange.note ?? ""));
      if (exchange.method === "CASH")
        statements.push(
          (await openCashForOutflow(db, user.id, -difference, session.id))
            .guardStatement,
        );
    }
    if (difference && exchange.method === "CASH")
      statements.push(
        cashMovement(
          db,
          session.id,
          difference,
          difference > 0 ? "SALE" : "REFUND",
          replacement,
          "Diferencia por cambio " + code,
          user.id,
        ),
      );
  }
  return c.json(
    await atomic(
      db,
      scope,
      operation,
      body,
      {
        id,
        amount,
        replacement_id: replacementId,
        status: replacementId
          ? "EXCHANGED"
          : amount
            ? "REFUND_PENDING"
            : "NO_REFUND_DUE",
      },
      statements,
      user,
      c.get("requestId"),
      id,
    ),
  );
});
