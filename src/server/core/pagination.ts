import type { Database } from "../../runtime/contracts";
import type { Context } from "hono";
import { z } from "zod";
import { Problem, type AppEnv } from "./contracts";
import { rows } from "./db";

export function searchWords(raw: string | undefined) {
  return [
    ...new Set((raw ?? "").trim().slice(0, 100).split(/\s+/).filter(Boolean)),
  ].slice(0, 10);
}

export async function pageRows(
  c: Context<AppEnv>,
  db: Database,
  query: string,
  ...parameters: unknown[]
) {
  const limit = z.coerce
    .number()
    .int()
    .min(1)
    .max(200)
    .parse(c.req.query("limit") ?? 100);
  const withoutLimit = query.replace(/\s+LIMIT\s+\d+\s*$/i, ""),
    match = withoutLimit.match(/\s+ORDER BY\s+([\w.]+)(?:\s+(ASC|DESC))?\s*$/i);
  if (!match)
    throw new Error("Paginated query requires an explicit stable order");
  const column = match[1].split(".").pop()!,
    direction = (match[2] ?? "ASC").toUpperCase(),
    base = withoutLimit.slice(0, match.index);
  const clean = new URL(c.req.url).searchParams;
  clean.delete("cursor");
  clean.delete("limit");
  clean.sort();
  const signature = c.req.path + "?" + clean.toString();
  let cursor: { value: string | number; id: string; signature: string } | null =
    null;
  const raw = c.req.query("cursor");
  if (raw) {
    try {
      if (raw.length > 8192) throw new Error();
      cursor = z
        .object({
          value: z.union([z.string().max(500), z.number()]),
          id: z.string().max(100),
          signature: z.string().max(1000),
        })
        .parse(JSON.parse(atob(raw)));
      if (cursor.signature !== signature) throw new Error();
    } catch {
      throw new Problem(
        422,
        "CURSOR_INVALID",
        "El cursor de paginación no es válido para esta búsqueda.",
      );
    }
  }
  const comparison = direction === "DESC" ? "<" : ">";
  const clause = cursor
    ? ` WHERE (${column}${comparison}? OR (${column}=? AND id${comparison}?))`
    : "";
  const result = await rows(
    db,
    `SELECT * FROM (${base}) AS records${clause} ORDER BY ${column} ${direction},id ${direction} LIMIT ?`,
    ...parameters,
    ...(cursor ? [cursor.value, cursor.value, cursor.id] : []),
    limit + 1,
  );
  const hasMore = result.length > limit;
  if (hasMore) result.pop();
  if (hasMore) {
    const last = result[result.length - 1];
    c.header(
      "X-Next-Cursor",
      btoa(
        JSON.stringify({ value: last[column], id: last.id, signature }).replace(
          /[^\x00-\x7f]/g,
          (character) =>
            "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0"),
        ),
      ),
    );
  }
  c.header("X-Page-Limit", String(limit));
  return result;
}
