import { activeBranch, branchContext } from "../../runtime/branch";
import type { Database, PreparedStatement, QueryDatabase } from "../../runtime/contracts";
import { Problem, type User } from "./contracts";

export const uid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
export const sql = (db: QueryDatabase, query: string, ...args: unknown[]) =>
  db.prepare(query).bind(...args);
export const rows = async <T = Record<string, any>>(
  db: QueryDatabase,
  query: string,
  ...args: unknown[]
) => (await sql(db, query, ...args).all<T>()).results;
export const one = async <T = Record<string, any>>(
  db: QueryDatabase,
  query: string,
  ...args: unknown[]
) => sql(db, query, ...args).first<T>();
export const guard = (db: Database, condition: string, ...args: unknown[]) =>
  sql(
    db,
    `INSERT INTO transaction_guards(ok) SELECT CASE WHEN ${condition} THEN 1 ELSE 0 END`,
    ...args,
  );
export function rotateCredentials(db: Database, userId: string) {
  return [
    sql(
      db,
      "INSERT INTO account_security(user_id,password_version) VALUES(?,2) ON CONFLICT(user_id) DO UPDATE SET password_version=password_version+1",
      userId,
    ),
    sql(db, "DELETE FROM sessions WHERE user_id=?", userId),
    sql(db, "DELETE FROM password_resets WHERE user_id=?", userId),
    sql(db, "DELETE FROM mfa_enrollments WHERE user_id=?", userId),
  ];
}
export async function hash(value: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
function canonical(value: any): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonical(value[key]))
        .join(",") +
      "}"
    );
  return JSON.stringify(value);
}
export async function requestHash(value: unknown) {
  return hash(canonical(value));
}
function scopedIntent(scope: string) {
  const branch = activeBranch();
  return branch === "principal" ||
    scope === "public-order" ||
    scope.startsWith("pos:")
    ? scope
    : "branch:" + branch + ":" + scope;
}
export async function replay(
  db: Database,
  scope: string,
  key: string,
  body: unknown,
) {
  const found = await one(
    db,
    "SELECT * FROM idempotency WHERE scope=? AND key=?",
    scopedIntent(scope),
    key,
  );
  if (!found) return null;
  if (found.request_hash !== (await requestHash(body)))
    throw new Problem(
      409,
      "IDEMPOTENCY_CONFLICT",
      "Esta operación ya se usó con datos distintos.",
    );
  return JSON.parse(found.response);
}
export async function atomic(
  db: Database,
  scope: string,
  key: string,
  body: unknown,
  result: unknown,
  statements: PreparedStatement[],
  actor: User | null,
  requestId: string,
  entityId: string,
) {
  const cached = await replay(db, scope, key, body);
  if (cached) return cached;
  try {
    await db.batch([
      sql(
        db,
        "INSERT INTO idempotency VALUES(?,?,?,?,?)",
        scopedIntent(scope),
        key,
        await requestHash(body),
        JSON.stringify(result),
        now(),
      ),
      ...(actor
        ? [
            guard(
              db,
              "EXISTS(SELECT 1 FROM users u LEFT JOIN account_security s ON s.user_id=u.id WHERE u.id=? AND u.active=1 AND COALESCE(s.password_version,1)=?)",
              actor.id,
              actor.auth_version ?? 1,
            ),
          ]
        : []),
      ...(actor && branchContext.getStore()
        ? [
            guard(
              db,
              "EXISTS(SELECT 1 FROM branches WHERE id=active_branch() AND (active=1 OR ?)) AND (?='OWNER' OR EXISTS(SELECT 1 FROM staff_branches WHERE user_id=? AND branch_id=active_branch()))",
              scope.startsWith("branch-") ? 1 : 0,
              actor.role,
              actor.id,
            ),
          ]
        : []),
      ...statements,
      sql(db, "DELETE FROM transaction_guards"),
      sql(
        db,
        "INSERT INTO audit_logs(id,actor_id,action,entity_id,request_id,created_at,branch_id) VALUES(?,?,?,?,?,?,?)",
        uid(),
        actor?.id ?? null,
        scope,
        entityId,
        requestId,
        now(),
        scope.startsWith("branch-") ? entityId : branchContext.getStore() ?? null,
      ),
    ]);
    return result;
  } catch (error) {
    const cachedAfter = await replay(db, scope, key, body);
    if (cachedAfter) return cachedAfter;
    const message = String(error);
    if (/constraint|ABORT|CASH_CLOSED|UNIQUE|CHECK/i.test(message))
      throw new Problem(
        409,
        "TRANSACTION_CONFLICT",
        "La operación no se aplicó: revisa existencias, estado, caja o datos duplicados y vuelve a intentar.",
      );
    throw error;
  }
}
export function movement(
  db: Database,
  variant: string,
  delta: number,
  reserve: number,
  type: string,
  source: string,
  reason: string,
  actor: string | null,
  cost: number | null = null,
) {
  return sql(
    db,
    "INSERT INTO inventory_movements VALUES(?,?,?,?,?,?,?,?,?,?,active_branch())",
    uid(),
    variant,
    delta,
    reserve,
    type,
    source,
    reason,
    cost,
    actor,
    now(),
  );
}
export function cashMovement(
  db: Database,
  session: string,
  amount: number,
  type: string,
  source: string,
  reason: string,
  actor: string,
) {
  return sql(
    db,
    "INSERT INTO cash_movements VALUES(?,?,?,?,?,?,?,?)",
    uid(),
    session,
    amount,
    type,
    source,
    reason,
    actor,
    now(),
  );
}
export function history(
  db: Database,
  order: string,
  from: string | null,
  to: string,
  actor: string | null,
  reason = "",
) {
  return sql(
    db,
    "INSERT INTO order_history VALUES(?,?,?,?,?,?,?)",
    uid(),
    order,
    from,
    to,
    reason,
    actor,
    now(),
  );
}
export async function openCash(db: Database, userId: string) {
  const session = await one(
    db,
    "SELECT * FROM branch_cash_sessions WHERE user_id=? AND closed_at IS NULL",
    userId,
  );
  if (!session)
    throw new Problem(
      409,
      "CASH_CLOSED",
      "Abre tu caja antes de registrar esta operación.",
    );
  return session;
}
export async function openCashForOutflow(
  db: Database,
  userId: string,
  outflowCents: number,
  sessionId?: string,
) {
  const session = await one(
    db,
    `SELECT s.*, s.opening + COALESCE((SELECT SUM(amount) FROM cash_movements WHERE session_id=s.id),0) AS current_expected
    FROM branch_cash_sessions s WHERE s.user_id=? AND s.closed_at IS NULL${sessionId ? " AND s.id=?" : ""}`,
    ...(sessionId ? [userId, sessionId] : [userId]),
  );
  if (!session)
    throw new Problem(
      409,
      "CASH_CLOSED",
      "Abre tu caja antes de registrar esta operación.",
    );
  if (session.current_expected < outflowCents)
    throw new Problem(
      409,
      "INSUFFICIENT_DRAWER_CASH",
      `El efectivo disponible en tu caja (Bs ${(session.current_expected / 100).toFixed(2)}) no alcanza para cubrir esta salida. Registra un ingreso de fondo o usa transferencia/QR.`,
    );
  return {
    session,
    guardStatement: guard(
      db,
      "EXISTS(SELECT 1 FROM branch_cash_sessions s WHERE s.id=? AND s.user_id=? AND s.closed_at IS NULL AND s.opening + COALESCE((SELECT SUM(amount) FROM cash_movements WHERE session_id=s.id),0)>=?)",
      session.id,
      userId,
      outflowCents,
    ),
  };
}
export function saleMovement(
  db: Database,
  variant: string,
  quantity: number,
  reserve: number,
  order: string,
  actor: string,
) {
  return sql(
    db,
    "INSERT INTO inventory_movements(branch_id,id,variant_id,delta,reserve_delta,type,source_id,reason,unit_cost,actor_id,created_at) SELECT active_branch(),?,variant_id,?,?,'SALE_OUT',order_id,'Venta entregada',unit_cost,?,? FROM order_items WHERE order_id=? AND variant_id=?",
    uid(),
    -quantity,
    -reserve,
    actor,
    now(),
    order,
    variant,
  );
}

export async function trackingToken(orderId: string, secret?: string) {
  if (!secret)
    throw new Problem(
      503,
      "TRACKING_NOT_CONFIGURED",
      "La tienda aún no configuró el seguimiento seguro.",
    );
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return Array.from(
    new Uint8Array(
      await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(orderId)),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
