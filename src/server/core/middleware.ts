import { staffBranch } from "../modules/store/branches";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { ZodError } from "zod";
import { Problem, type AppEnv } from "./contracts";
import { hash, one, uid } from "./db";
import { currentUser } from "../modules/auth";

const restoreUpload =
  /^\/api\/v1\/operations\/restore\/(?:start|[^/]+\/media)$/;

export function applyCoreMiddleware(app: Hono<AppEnv>) {
  app.use("*", async (c, next) => {
    c.set("requestId", uid());
    await next();
    c.header("X-Request-Id", c.get("requestId"));
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "SAMEORIGIN");
    const privateUrl =
      /^\/(pedido|recuperar|api\/v1\/public\/track)(\/|$)/.test(c.req.path);
    c.header(
      "Referrer-Policy",
      privateUrl ? "no-referrer" : "strict-origin-when-cross-origin",
    );
    if (privateUrl) {
      c.header("X-Robots-Tag", "noindex, nofollow");
      c.header("Cache-Control", "no-store");
    }
    c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    c.header(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains",
    );
    if (
      c.req.path.startsWith("/api/") &&
      !c.res.headers.get("Content-Type")?.startsWith("text/event-stream")
    )
      c.header("Cache-Control", "no-store");
  });

  app.use("/api/*", async (c, next) => {
    const largeRestore =
      restoreUpload.test(c.req.path) &&
      c.env.OPERATIONS_SECRET &&
      (await hash(c.req.header("X-Microstore-Operations") ?? "")) ===
        (await hash(c.env.OPERATIONS_SECRET));
    return bodyLimit({
      maxSize: largeRestore ? 12_000_000 : 3_000_000,
      onError: (c) =>
        c.json(
          {
            code: "BODY_TOO_LARGE",
            detail: "La solicitud supera el tamaño permitido.",
          },
          413,
        ),
    })(c, next);
  });

  app.use("/api/*", async (c, next) => {
    if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
      const origin = c.req.header("origin");
      if (origin !== new URL(c.req.url).origin)
        throw new Problem(
          403,
          "CSRF_REJECTED",
          "El origen de la solicitud no es válido.",
        );
      if (
        !restoreUpload.test(c.req.path) &&
        Number(c.req.header("content-length") ?? 0) > 3000000
      )
        throw new Problem(
          413,
          "BODY_TOO_LARGE",
          "El archivo es demasiado grande.",
        );
    }
    await next();
  });

  app.use("/api/v1/*", async (c, next) => {
    if (
      !["GET", "HEAD", "OPTIONS"].includes(c.req.method) &&
      !c.req.path.startsWith("/api/v1/operations/") &&
      (await one(c.env.DB, "SELECT id FROM restore_state WHERE id=1"))
    )
      throw new Problem(503, "RESTORING", "La tienda está en restauración.");
    if (
      !["GET", "HEAD", "OPTIONS"].includes(c.req.method) &&
      (c.req.path.startsWith("/api/v1/admin/") ||
        c.req.path.startsWith("/api/v1/pos/") ||
        c.req.path === "/api/v1/public/orders")
    ) {
      const config = await one(
        c.env.DB,
        "SELECT maintenance_mode FROM store_config WHERE id=1",
      );
      const administrative =
        c.req.path.startsWith("/api/v1/admin/config") ||
        c.req.path.startsWith("/api/v1/admin/backups");
      if (config?.maintenance_mode && !administrative)
        throw new Problem(
          503,
          "MAINTENANCE",
          "La tienda está en mantenimiento.",
        );
    }
    await next();
  });

  app.use("/api/v1/public/*", async (c, next) => {
    if (
      /^\/api\/v1\/public\/(selection|variant-filters|availability|product(?:s)?|categories)(?:\/|$)/.test(
        c.req.path,
      ) &&
      (
        await one(
          c.env.DB,
          "SELECT catalog_enabled FROM store_config WHERE id=1",
        )
      )?.catalog_enabled === 0
    )
      throw new Problem(
        404,
        "CATALOG_DISABLED",
        "El catálogo público está deshabilitado.",
      );
    await next();
  });

  app.use("/api/v1/admin/*", async (c, next) => {
    const user = await currentUser(c.req.raw, c.env.DB);
    if (!user)
      throw new Problem(401, "UNAUTHORIZED", "Inicia sesión para continuar.");
    c.set("user", user);
    await staffBranch(c, next);
  });

  app.use("/api/v1/pos/*", async (c, next) => {
    const user = await currentUser(c.req.raw, c.env.DB);
    if (!user)
      throw new Problem(401, "UNAUTHORIZED", "Inicia sesión para continuar.");
    c.set("user", user);
    await staffBranch(c, next);
  });

  app.onError((error, c) => {
    if (error instanceof SyntaxError)
      return c.json(
        {
          code: "INVALID_JSON",
          detail: "La solicitud no contiene JSON válido.",
          request_id: c.get("requestId"),
        },
        400,
      );
    if (error instanceof ZodError)
      return c.json(
        {
          code: "VALIDATION",
          detail: error.issues.map((i) => i.message).join("; "),
          request_id: c.get("requestId"),
        },
        422,
      );
    if (error instanceof Problem)
      return c.json(
        {
          code: error.code,
          detail: error.message,
          request_id: c.get("requestId"),
        },
        error.status as 400,
      );
    console.error(
      JSON.stringify({
        request_id: c.get("requestId"),
        error_code: "UNEXPECTED_FAILURE",
        error_type: error.name,
      }),
    );
    return c.json(
      {
        code: "INTERNAL_ERROR",
        detail: "No se pudo completar la operación. Intenta nuevamente.",
        request_id: c.get("requestId"),
      },
      500,
    );
  });
}
