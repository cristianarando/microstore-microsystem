import type { Context } from "hono";
import { Problem, type AppEnv } from "./contracts";

export function key(c: Context<AppEnv>) {
  const value = c.req.header("Idempotency-Key");
  if (!value || value.length > 120)
    throw new Problem(
      400,
      "IDEMPOTENCY_REQUIRED",
      "Falta el identificador de la operación.",
    );
  return value;
}

export async function credentialFingerprint(
  secret: string | undefined,
  data: object,
) {
  if (!secret || secret.length < 32)
    throw new Problem(
      503,
      "SECRET_NOT_CONFIGURED",
      "Configura la clave de seguridad de la instalación.",
    );
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode("microstore-credential-intent-v1:" + JSON.stringify(data)),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
