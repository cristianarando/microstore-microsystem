import type { Bindings } from "../../core/contracts";
import { now, one, rows, sql } from "../../core/db";
import { pruneBackups } from "./backup";
import { integrity } from "./integrity";

export async function maintenance(env: Bindings) {
  const time = now();
  await env.DB.batch([
    sql(env.DB, "DELETE FROM sessions WHERE expires_at<=?", time),
    sql(
      env.DB,
      "DELETE FROM password_resets WHERE expires_at<=? OR used=1",
      time,
    ),
    sql(env.DB, "DELETE FROM mfa_enrollments WHERE expires_at<=?", time),
    sql(
      env.DB,
      "DELETE FROM rate_limits WHERE reset_at<=?",
      Math.floor(Date.now() / 1000),
    ),
  ]);
  const config = await one(
    env.DB,
    "SELECT pending_expiry_hours FROM store_config WHERE id=1",
  );
  if (config) {
    const cutoff = new Date(
      Date.now() - config.pending_expiry_hours * 3600000,
    ).toISOString();
    while (true) {
      const candidates = await rows(
        env.DB,
        "SELECT id FROM orders WHERE status='PENDING_CONFIRMATION' AND created_at<=? ORDER BY created_at,id LIMIT 100",
        cutoff,
      );
      if (!candidates.length) break;
      const ids = candidates.map((order) => order.id);
      // Recheck status inside one transaction so a concurrent confirmation wins safely.
      const eligible =
        "status='PENDING_CONFIRMATION' AND id IN (" +
        ids.map(() => "?").join(",") +
        ")";
      await env.DB.batch([
        sql(
          env.DB,
          "INSERT INTO order_history SELECT lower(hex(randomblob(16))),id,'PENDING_CONFIRMATION','CANCELLED','Solicitud sin confirmar vencida',NULL,? FROM orders WHERE " +
            eligible,
          time,
          ...ids,
        ),
        sql(
          env.DB,
          "INSERT INTO audit_logs(id,actor_id,action,entity_id,request_id,created_at,branch_id) SELECT lower(hex(randomblob(16))),NULL,'pending-expired',id,lower(hex(randomblob(16))),?,branch_id FROM orders WHERE " +
            eligible,
          time,
          ...ids,
        ),
        sql(
          env.DB,
          "UPDATE orders SET status='CANCELLED',version=version+1 WHERE " +
            eligible,
          ...ids,
        ),
      ]);
      if (ids.length < 100) break;
    }
  }
  await pruneBackups(env).catch(() => {});
  return integrity(env.DB);
}
