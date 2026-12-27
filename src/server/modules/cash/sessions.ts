import { Hono } from "hono";
import { z } from "zod";
import { can } from "../../../shared/permissions";
import { authorize, cents, Problem, text, type AppEnv } from "../../core/contracts";
import {
  atomic,
  cashMovement,
  guard,
  now,
  one,
  openCash,
  openCashForOutflow,
  replay,
  sql,
  uid,
} from "../../core/db";
import { key } from "../../core/idempotency";
import { pageRows, searchWords } from "../../core/pagination";

export const cashSessionRoutes = new Hono<AppEnv>();

const tenderTotals = `(SELECT json_group_object(method, amount) FROM (
  SELECT p.method, SUM(p.amount) AS amount FROM payments p
  JOIN orders o ON o.id=p.order_id WHERE o.session_id=s.id GROUP BY p.method
)) AS tender_totals`;

cashSessionRoutes.get("/cash/current", async (c) => {
  const user = c.get("user");
  authorize(user, "sales");
  const current = await one(
    c.env.DB,
    `SELECT s.*,${tenderTotals},u.name AS cashier,
    s.opening+COALESCE(SUM(m.amount),0) AS current_expected
    FROM branch_cash_sessions s JOIN users u ON u.id=s.user_id
    LEFT JOIN cash_movements m ON m.session_id=s.id
    WHERE s.user_id=? AND s.closed_at IS NULL GROUP BY s.id`,
    user.id,
  );
  return c.json({ current });
});

cashSessionRoutes.get("/cash/sessions", async (c) => {
  const user = c.get("user");
  authorize(user, "sales");
  return c.json(
    await pageRows(
      c,
      c.env.DB,
      `SELECT s.*, ${tenderTotals},u.name AS cashier,s.opening+COALESCE(SUM(m.amount),0) AS current_expected FROM branch_cash_sessions s JOIN users u ON u.id=s.user_id LEFT JOIN cash_movements m ON m.session_id=s.id WHERE (?=1 OR s.user_id=?) GROUP BY s.id ORDER BY opened_at DESC LIMIT 100`,
      can(user, "finance") ? 1 : 0,
      user.id,
    ),
  );
});

cashSessionRoutes.get("/cash/movements", async (c) => {
  const user = c.get("user");
  authorize(user, "sales");
  const words = searchWords(c.req.query("q"));
  const search = words.length
    ? " AND " +
      words
        .map(
          () =>
            "instr(search_fold(m.reason || ' ' || u.name || ' ' || m.type), search_fold(?)) > 0",
        )
        .join(" AND ")
    : "";
  return c.json(
    await pageRows(
      c,
      c.env.DB,
      `SELECT m.*,u.name AS actor FROM cash_movements m JOIN branch_cash_sessions s ON s.id=m.session_id JOIN users u ON u.id=m.actor_id WHERE (?=1 OR s.user_id=?)${search} ORDER BY m.created_at DESC LIMIT 300`,
      can(user, "finance") ? 1 : 0,
      user.id,
      ...words,
    ),
  );
});

cashSessionRoutes.post("/cash/sessions", async (c) => {
  const user = c.get("user");
  authorize(user, "sales");
  const body = z
      .object({ opening: cents, register_name: text })
      .parse(await c.req.json()),
    id = uid();
  return c.json(
    await atomic(
      c.env.DB,
      "cash-open:" + user.id,
      key(c),
      body,
      { id },
      [
        sql(
          c.env.DB,
          "INSERT INTO cash_sessions(branch_id,id,register_name,user_id,opening,opened_at) VALUES(active_branch(),?,?,?,?,?)",
          id,
          body.register_name,
          user.id,
          body.opening,
          now(),
        ),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});

cashSessionRoutes.post("/cash/sessions/:id/close", async (c) => {
  const user = c.get("user");
  authorize(user, "sales");
  const body = z
      .object({
        counted: z.number().int().nonnegative(),
        reason: z.string().trim().max(500).default(""),
        expected_balance: z.number().int().optional(),
      })
      .parse(await c.req.json()),
    db = c.env.DB,
    id = c.req.param("id");
  const scope = "cash-close:" + id,
    operation = key(c);
  const session = await one(
    db,
    `SELECT s.*,s.opening + COALESCE((SELECT SUM(amount) FROM cash_movements WHERE session_id=s.id),0) AS current_expected
    FROM branch_cash_sessions s WHERE s.id=?`,
    id,
  );
  if (!session) throw new Problem(404, "NOT_FOUND", "Caja no encontrada.");
  if (session.user_id !== user.id && !can(user, "finance"))
    throw new Problem(403, "FORBIDDEN", "Solo puedes cerrar tu propia caja.");
  const cached = await replay(db, scope, operation, body);
  if (cached) return c.json(cached);
  if (
    body.expected_balance !== undefined &&
    body.expected_balance !== session.current_expected
  )
    throw new Problem(
      409,
      "CASH_BALANCE_CHANGED",
      "Hubo movimientos durante el arqueo. Revisa el saldo actualizado y vuelve a confirmar el cierre.",
    );
  if (
    body.counted !== session.current_expected &&
    body.reason.length < 3
  )
    throw new Problem(
      422,
      "REASON_REQUIRED",
      "Indica el motivo de la diferencia de caja (mínimo 3 caracteres).",
    );
  const statement = sql(
    db,
    "UPDATE cash_sessions SET expected=opening+COALESCE((SELECT SUM(amount) FROM cash_movements WHERE session_id=?),0),counted=?,difference=?-(opening+COALESCE((SELECT SUM(amount) FROM cash_movements WHERE session_id=?),0)),closed_at=?,reason=? WHERE id=?",
    id,
    body.counted,
    body.counted,
    id,
    now(),
    body.reason,
    id,
  );
  return c.json(
    await atomic(
      db,
      scope,
      operation,
      body,
      { ok: true },
      [
        guard(
          db,
          `EXISTS(SELECT 1 FROM branch_cash_sessions s WHERE s.id=? AND s.closed_at IS NULL
            AND s.opening + COALESCE((SELECT SUM(amount) FROM cash_movements WHERE session_id=s.id),0)=?)`,
          id,
          session.current_expected,
        ),
        statement,
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});

cashSessionRoutes.post("/cash/movements", async (c) => {
  const user = c.get("user");
  authorize(user, "sales");
  const body = z
      .object({
        session_id: z.string().min(1).max(100).optional(),
        amount: z
          .number()
          .int()
          .min(-100000000)
          .max(100000000)
          .refine((n) => n !== 0),
        reason: z.string().min(3).max(500),
      })
      .parse(await c.req.json()),
    operation = key(c),
    scope =
      "cash-manual:" + user.id + (body.session_id ? ":" + body.session_id : "");
  // Older clients omit the shift. Recover their committed entry before selecting an open shift.
  const previous = await replay(c.env.DB, scope, operation, body);
  if (previous) return c.json(previous);
  const outflow =
    body.amount < 0
      ? await openCashForOutflow(c.env.DB, user.id, -body.amount, body.session_id)
      : null;
  const sessionId =
    outflow?.session.id ?? body.session_id ?? (await openCash(c.env.DB, user.id)).id;
  const id = uid();
  return c.json(
    await atomic(
      c.env.DB,
      scope,
      operation,
      body,
      { id },
      [
        outflow
          ? outflow.guardStatement
          : guard(
              c.env.DB,
              "EXISTS(SELECT 1 FROM branch_cash_sessions WHERE id=? AND user_id=? AND closed_at IS NULL)",
              sessionId,
              user.id,
            ),
        cashMovement(
          c.env.DB,
          sessionId,
          body.amount,
          body.amount > 0 ? "MANUAL_IN" : "MANUAL_OUT",
          id,
          body.reason,
          user.id,
        ),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});
