import { Hono } from "hono";
import { auditLabels } from "../../../shared/audit-labels";
import { foldSearch } from "../../../shared/product-search";
import { authorize, type AppEnv } from "../../core/contracts";
import { pageRows, searchWords } from "../../core/pagination";

export const auditRoutes = new Hono<AppEnv>();

auditRoutes.get("/audit", async (c) => {
  authorize(c.get("user"), "owner");
  const predicates: string[] = [];
  const params: unknown[] = [];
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
      `SELECT a.*,u.name AS actor FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id${where} ORDER BY a.created_at DESC LIMIT 300`,
      ...params,
    ),
  );
});
