import { Hono } from "hono";
import type { AppEnv, Bindings } from "./core/contracts";
import { one } from "./core/db";
import { applyCoreMiddleware } from "./core/middleware";
import { registerModules } from "./modules";
import { beginBackup, createBackup, maintenance } from "./modules/operations";
import { renderPublicHtml } from "./modules/storefront";

const app = new Hono<AppEnv>();

applyCoreMiddleware(app);
registerModules(app);

app.get("*", async (c) => {
  const response = await c.env.ASSETS.fetch(c.req.raw);
  const headers = new Headers(response.headers);
  headers.set(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; frame-src 'self' https://www.google.com/maps https://www.google.com/maps/embed; frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
  );
  if (c.req.path.startsWith("/admin") || c.req.path.startsWith("/pos"))
    headers.set("X-Robots-Tag", "noindex, nofollow");
  return renderPublicHtml(
    c,
    new Response(response.body, { status: response.status, headers }),
  );
});

export default app;

export async function runDailyTasks(
  env: Bindings,
  trigger: "scheduled" | "startup" = "scheduled",
) {
  if (await one(env.DB, "SELECT id FROM restore_state WHERE id=1")) return;
  const failures: Error[] = [];
  try {
    const check = await maintenance(env);
    if (!check.ok) throw new Error("Store reconciliation failed");
  } catch (error) {
    failures.push(
      error instanceof Error ? error : new Error("Daily maintenance failed"),
    );
  }
  // Snapshot creation independently reconciles its input even if expiry work failed.
  if (
    env.BACKUP_SECRET &&
    (await one(env.DB, "SELECT id FROM users LIMIT 1"))
  ) {
    // The freshness shortcut is for startup only. A manual copy must not
    // cancel the next scheduled recovery point.
    const recent =
      trigger === "startup" &&
      (await one(
        env.DB,
        "SELECT id FROM backup_runs WHERE status='COMPLETED' AND created_at>? LIMIT 1",
        new Date(Date.now() - 20 * 3600000).toISOString(),
      ));
    if (!recent) {
      try {
        const result = await createBackup(env, await beginBackup(env));
        if (result.external === "FAILED")
          failures.push(
            new Error(
              "Local backup completed but external verification failed",
            ),
          );
      } catch (error) {
        failures.push(
          error instanceof Error ? error : new Error("Daily backup failed"),
        );
      }
    }
  }
  if (failures.length)
    throw new AggregateError(
      failures,
      failures.map((error) => error.message).join(". "),
    );
}
