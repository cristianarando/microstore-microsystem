import { z } from "zod";
import { Hono } from "hono";
import { auditLabels } from "../../../shared/audit-labels";
import { foldSearch } from "../../../shared/product-search";
import { authorize, Problem, type AppEnv } from "../../core/contracts";
import { pageRows, searchWords } from "../../core/pagination";

const isoDate = z.iso.date();
const source = `CASE WHEN a.actor_id IS NOT NULL THEN 'staff'
  WHEN a.action='public-order' THEN 'public'
  WHEN a.action='pending-expired' THEN 'system' ELSE 'unknown' END`;

function boliviaDayStart(day: string) {
  const date = new Date(day + "T00:00:00-04:00");
  if (Number.isNaN(date.getTime()))
    throw new Problem(422, "DATE_INVALID", "Usa fechas en formato AAAA-MM-DD.");
  return date;
}

export const auditRoutes = new Hono<AppEnv>();

auditRoutes.get("/audit", async (c) => {
  authorize(c.get("user"), "owner");
  const start = c.req.query("start")?.trim() || "",
    end = c.req.query("end")?.trim() || "",
    actorId = c.req.query("actor_id")?.trim() || "";
  if (
    (start && !isoDate.safeParse(start).success) ||
    (end && !isoDate.safeParse(end).success)
  )
    throw new Problem(422, "DATE_INVALID", "Usa fechas en formato AAAA-MM-DD.");
  if (start && end && start > end)
    throw new Problem(
      422,
      "DATE_RANGE",
      "La fecha inicial no puede ser posterior a la fecha final.",
    );
  const predicates: string[] = [];
  const params: unknown[] = [];
  if (start) {
    predicates.push("a.created_at >= ?");
    params.push(boliviaDayStart(start).toISOString());
  }
  if (end) {
    predicates.push("a.created_at < ?");
    params.push(
      new Date(boliviaDayStart(end).getTime() + 86400000).toISOString(),
    );
  }
  if (actorId === "public" || actorId === "system" || actorId === "unknown") {
    predicates.push(`(${source})=?`);
    params.push(actorId);
  } else if (actorId) {
    predicates.push("a.actor_id = ?");
    params.push(actorId);
  }
  for (const word of searchWords(c.req.query("q"))) {
    const folded = foldSearch(word);
    const matchingPrefixes = Object.entries(auditLabels)
      .filter(([, label]) => foldSearch(label).includes(folded))
      .map(([prefix]) => prefix);
    const rawClause =
      "instr(search_fold(a.action || ' ' || a.entity_id || ' ' || a.request_id || ' ' || COALESCE(u.name,'')), search_fold(?)) > 0";
    if (matchingPrefixes.length) {
      const labelClauses = matchingPrefixes
        .map(() => "(a.action=? OR a.action LIKE ?)")
        .join(" OR ");
      predicates.push(`(${rawClause} OR ${labelClauses})`);
      params.push(word);
      for (const prefix of matchingPrefixes) params.push(prefix, prefix + ":%");
    } else {
      predicates.push(rawClause);
      params.push(word);
    }
  }
  const where = predicates.length ? " WHERE " + predicates.join(" AND ") : "";
  return c.json(
    await pageRows(
      c,
      c.env.DB,
      `SELECT a.*,u.name AS actor,${source} AS source,b.name AS branch_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id LEFT JOIN branches b ON b.id=a.branch_id${where} ORDER BY a.created_at DESC LIMIT 300`,
      ...params,
    ),
  );
});
