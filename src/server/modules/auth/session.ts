import type { Database } from "../../../runtime/contracts";
import { Problem, type User } from "../../core/contracts";
import { hash, now, one, sql } from "../../core/db";

export async function rateLimit(
  db: Database,
  key: string,
  max: number,
  seconds: number,
) {
  const time = Math.floor(Date.now() / 1000);
  const row = await sql(
    db,
    "INSERT INTO rate_limits(key,count,reset_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN reset_at<=? THEN 1 ELSE count+1 END,reset_at=CASE WHEN reset_at<=? THEN ? ELSE reset_at END RETURNING count",
    key,
    time + seconds,
    time,
    time,
    time + seconds,
  ).first<{ count: number }>();
  if (row && row.count > max)
    throw new Problem(
      429,
      "RATE_LIMITED",
      "Demasiados intentos. Espera unos minutos y vuelve a intentar.",
    );
}

export function extractSessionCookie(cookieHeader: string | null | undefined) {
  return cookieHeader?.match(/(?:^|;\s*)microstore_session=([^;]+)/)?.[1];
}

export async function currentUser(request: Request, db: Database) {
  const cookie = extractSessionCookie(request.headers.get("cookie"));
  if (!cookie) return null;
  return userForSession(db, await hash(cookie));
}

export function userForSession(db: Database, tokenHash: string) {
  return one<User>(
    db,
    "SELECT u.id,u.name,u.email,u.role,COALESCE(a.password_version,1) AS auth_version FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN account_security a ON a.user_id=u.id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1",
    tokenHash,
    now(),
  );
}
