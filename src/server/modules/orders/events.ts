import { activeBranch } from "../../../runtime/branch";
import { Hono } from "hono";
import { authorize, type AppEnv } from "../../core/contracts";
import { subscribeStoreEvents, type StoreEvent } from "../../core/events";
import { can } from "../../../shared/permissions";
import { extractSessionCookie, userForSession } from "../auth/session";
import { hash, one } from "../../core/db";

export const orderEventRoutes = new Hono<AppEnv>();

const HEARTBEAT_INTERVAL_MS = 25_000;

orderEventRoutes.get("/admin/orders/events", async (c) => {
  authorize(c.get("user"), "sales");
  const sessionHash = await hash(extractSessionCookie(c.req.header("cookie")) ?? "");
  const branch = activeBranch();
  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let heartbeat: NodeJS.Timeout | undefined;
      let unsubscribe = () => {};

      const close = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        c.req.raw.signal.removeEventListener("abort", close);
        try {
          controller.close();
        } catch {}
      };

      cleanup = close;

      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          close();
        }
      };

      write(": connected\n\n");

      let delivery = Promise.resolve();
      const writeIfAuthorized = (chunk: string, orderId?: string) => {
        // Serialize checks so later events cannot overtake earlier ones.
        delivery = delivery
          .then(async () => {
            if (closed) return;
            const user = await userForSession(c.env.DB, sessionHash);
            if (!can(user, "sales")) return close();
            if (
              user?.role !== "OWNER" &&
              !(await one(
                c.env.DB,
                "SELECT 1 FROM staff_branches WHERE user_id=? AND branch_id=?",
                user?.id,
                branch,
              ))
            )
              return close();
            if (
              orderId &&
              !(await one(
                c.env.DB,
                "SELECT 1 FROM orders WHERE id=? AND branch_id=?",
                orderId,
                branch,
              ))
            )
              return;
            write(chunk);
          })
          .catch(close);
      };

      unsubscribe = subscribeStoreEvents(c.env.DB, {
        send(event: StoreEvent) {
          writeIfAuthorized(
            `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
            event.type === "order.created" ? event.order.id : event.orderId,
          );
        },
        close,
      });

      heartbeat = setInterval(() => {
        writeIfAuthorized(": heartbeat\n\n");
      }, HEARTBEAT_INTERVAL_MS);
      heartbeat.unref?.();

      if (c.req.raw.signal.aborted) close();
      else c.req.raw.signal.addEventListener("abort", close, { once: true });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
});
