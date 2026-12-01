import { Hono } from "hono";
import { z } from "zod";
import { authorize, cents, Problem, text, type AppEnv } from "../../core/contracts";
import {
  atomic,
  cashMovement,
  guard,
  now,
  one,
  openCashForOutflow,
  sql,
  uid,
} from "../../core/db";
import { key } from "../../core/idempotency";
import { pageRows, searchWords } from "../../core/pagination";

export const expenseRoutes = new Hono<AppEnv>();

expenseRoutes.get("/expenses", async (c) => {
  authorize(c.get("user"), "finance");
  const words = searchWords(c.req.query("q"));
  const where = words.length
    ? " WHERE " +
      words
        .map(
          () =>
            "instr(search_fold(description || ' ' || category), search_fold(?)) > 0",
        )
        .join(" AND ")
    : "";
  return c.json(
    await pageRows(
      c,
      c.env.DB,
      `SELECT * FROM branch_expenses${where} ORDER BY incurred_on DESC LIMIT 500`,
      ...words,
    ),
  );
});

expenseRoutes.post("/expenses", async (c) => {
  const user = c.get("user");
  authorize(user, "finance");
  const body = z
      .object({
        description: text,
        category: text,
        amount: cents.refine((n) => n > 0),
        method: z.enum(["CASH", "BANK_TRANSFER", "BANK_QR"]),
        paid: z.boolean(),
        incurred_on: z.iso.date(),
      })
      .parse(await c.req.json()),
    id = uid(),
    db = c.env.DB;
  const statements = [
    sql(
      db,
      "INSERT INTO expenses VALUES(?,?,?,?,?,?,?,?,?,active_branch())",
      id,
      body.category,
      body.description,
      body.amount,
      body.method,
      body.paid ? 1 : 0,
      body.incurred_on,
      user.id,
      now(),
    ),
  ];
  if (body.method === "CASH" && body.paid) {
    const outflow = await openCashForOutflow(db, user.id, body.amount);
    statements.push(
      outflow.guardStatement,
      cashMovement(
        db,
        outflow.session.id,
        -body.amount,
        "EXPENSE",
        id,
        body.description,
        user.id,
      ),
    );
  }
  return c.json(
    await atomic(
      db,
      "expense:" + user.id,
      key(c),
      body,
      { id },
      statements,
      user,
      c.get("requestId"),
      id,
    ),
  );
});

expenseRoutes.post("/expenses/:id/settle", async (c) => {
  const user = c.get("user");
  authorize(user, "finance");
  const db = c.env.DB,
    id = c.req.param("id"),
    expense = await one(db, "SELECT * FROM branch_expenses WHERE id=?", id);
  if (!expense) throw new Problem(404, "NOT_FOUND", "Gasto no encontrado.");
  const statements = [
    guard(
      db,
      "EXISTS(SELECT 1 FROM branch_expenses WHERE id=? AND paid=0)",
      id,
    ),
    sql(db, "UPDATE expenses SET paid=1 WHERE id=?", id),
  ];
  if (expense.method === "CASH") {
    const outflow = await openCashForOutflow(db, user.id, expense.amount);
    statements.push(
      outflow.guardStatement,
      cashMovement(
        db,
        outflow.session.id,
        -expense.amount,
        "EXPENSE",
        id,
        expense.description,
        user.id,
      ),
    );
  }
  return c.json(
    await atomic(
      db,
      "expense-settle:" + id,
      key(c),
      {},
      { ok: true },
      statements,
      user,
      c.get("requestId"),
      id,
    ),
  );
});
