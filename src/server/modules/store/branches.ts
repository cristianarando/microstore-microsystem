import type { Database } from "../../../runtime/contracts";
import { Hono, type Context, type Next } from "hono";
import { z } from "zod";
import { branchContext } from "../../../runtime/branch";
import { authorize, Problem, text, type AppEnv } from "../../core/contracts";
import { atomic, guard, one, rows, sql, uid } from "../../core/db";
import { key } from "../../core/idempotency";

export const branchRoutes = new Hono<AppEnv>();
const access =
  "(?='OWNER' OR EXISTS(SELECT 1 FROM staff_branches a WHERE a.branch_id=b.id AND a.user_id=?))";

export async function allowedBranches(
  db: Database,
  user: { id: string; role: string },
) {
  return rows(
    db,
    "SELECT b.* FROM branches b WHERE " +
      access +
      " ORDER BY active DESC,(b.id='principal') DESC,b.name",
    user.role,
    user.id,
  );
}

export async function staffBranch(c: Context<AppEnv>, next: Next) {
  const user = c.get("user"),
    db = c.env.DB;
  if (c.req.method === "GET" && c.req.path.endsWith("/admin/branches"))
    return next();
  const requested = c.req.header("X-Branch-Id") || c.req.query("branch");
  if (c.req.path.endsWith("/reports") && c.req.query("consolidated") === "1") {
    authorize(user, "owner");
    return branchContext.run("*", next);
  }
  const branches = await allowedBranches(db, user);
  const selected = requested
    ? branches.find((b) => b.id === requested)
    : branches[0];
  if (!selected)
    throw new Problem(
      403,
      "BRANCH_DENIED",
      "No tienes acceso a esta sucursal.",
    );
  if (
    !selected.active &&
    c.req.method !== "GET" &&
    c.req.path !== "/api/v1/pos/checkout" &&
    !c.req.path.startsWith("/api/v1/admin/branches")
  )
    throw new Problem(
      409,
      "BRANCH_CLOSED",
      "Esta sucursal está desactivada. Elige una sucursal activa.",
    );
  return branchContext.run(selected.id, next);
}

// Build the preview and the transactional close guard from the same conditions.
const blockers = [
  ["pedidos", "orders", "status NOT IN ('CANCELLED','FULFILLED')"],
  ["turnos", "cash_sessions", "closed_at IS NULL"],
  ["conteos", "stock_counts", "applied_at IS NULL"],
  ["compras", "purchases", "status IN ('ORDERED','PARTIALLY_RECEIVED')"],
  ["tickets en espera", "held_tickets", "1"],
  ["traslados", "transfers", "received_at IS NULL"],
].map(([label, table, predicate]) => ({
  label,
  query: `SELECT COUNT(*) FROM ${table} WHERE ${table === "transfers" ? "b.id IN (origin,destination)" : "branch_id=b.id"} AND ${predicate}`,
}));
const totals = blockers.map(({ query }, i) => `(${query}) AS n${i}`).join(",");
async function pendingWork(db: Database) {
  const data = await rows(db, `SELECT b.id,${totals} FROM branches b`);
  return new Map(
    data.map((row) => [
      row.id,
      blockers.flatMap(({ label }, i) =>
        row["n" + i] ? [label + " (" + row["n" + i] + ")"] : [],
      ),
    ]),
  );
}

branchRoutes.get("/branches", async (c) => {
  const u = c.get("user");
  const branches = await allowedBranches(c.env.DB, u);
  if (u.role !== "OWNER") return c.json(branches);
  const pending = await pendingWork(c.env.DB);
  return c.json(branches.map((b) => ({ ...b, pending: pending.get(b.id) })));
});

const details = z.object({
  name: text,
  address: z.string().trim().max(500),
  whatsapp: z.string().regex(/^591[67]\d{7}$/, "Ingresa el WhatsApp con 591."),
  hours: z.string().trim().max(500),
  pickup_enabled: z.boolean(),
  delivery_enabled: z.boolean(),
  active: z.boolean(),
});

async function save(c: Context<AppEnv>, id: string, create: boolean) {
  const user = c.get("user");
  authorize(user, "owner");
  const body = details.parse(await c.req.json()),
    db = c.env.DB;
  const args = [
    body.name,
    body.address,
    body.whatsapp,
    body.hours,
    +body.pickup_enabled,
    +body.delivery_enabled,
    +body.active,
    id,
  ];
  const statements = [];
  if (!create)
    statements.push(guard(db, "EXISTS(SELECT 1 FROM branches WHERE id=?)", id));
  if (!body.active && !create) {
    const pending = (await pendingWork(db)).get(id) ?? [];
    if (pending.length)
      throw new Problem(
        409,
        "BRANCH_BUSY",
        "Resuelve primero " + pending.join(", ") + ".",
      );
    const condition = `EXISTS(SELECT 1 FROM branches WHERE active=1 AND id<>?)
      AND EXISTS(SELECT 1 FROM branches b WHERE b.id=? AND ${blockers.map(({ query }) => `(${query})=0`).join(" AND ")})`;
    if (!(await one(db, "SELECT (" + condition + ") AS ok", id, id))?.ok)
      throw new Problem(
        409,
        "BRANCH_BUSY",
        "Mantén al menos una sucursal activa y resuelve las tareas pendientes.",
      );
    statements.push(guard(db, condition, id, id));
  }
  statements.push(
    sql(
      db,
      create
        ? "INSERT INTO branches(name,address,whatsapp,hours,pickup_enabled,delivery_enabled,active,id) VALUES(?,?,?,?,?,?,?,?)"
        : "UPDATE branches SET name=?,address=?,whatsapp=?,hours=?,pickup_enabled=?,delivery_enabled=?,active=? WHERE id=?",
      ...args,
    ),
  );
  if (id === "principal")
    statements.push(
      sql(
        db,
        "UPDATE store_config SET address=?,whatsapp=?,hours=?,version=version+1 WHERE id=1",
        body.address,
        body.whatsapp,
        body.hours,
      ),
    );
  return c.json(
    await atomic(
      db,
      create ? "branch-create" : "branch-edit:" + id,
      key(c),
      body,
      { id },
      statements,
      user,
      c.get("requestId"),
      id,
    ),
  );
}
branchRoutes.post("/branches", (c) => save(c, uid(), true));
branchRoutes.patch("/branches/:id", (c) => save(c, c.req.param("id"), false));
