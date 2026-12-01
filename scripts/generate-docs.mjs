import { DatabaseSync } from "node:sqlite";
import { readFile, readdir, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

// Generate reference material from source and a fresh isolated migration database.
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

const mountSources = [
  await readFile("src/server/index.ts", "utf8"),
  await readFile("src/server/modules/index.ts", "utf8"),
];
const mounts = new Map();
for (const src of mountSources) {
  for (const match of src.matchAll(/app\.route\(\s*"([^"]+)",\s*(\w+)\)/g)) {
    mounts.set(match[2], match[1]);
  }
}

async function listTsFiles(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) =>
      path.join(entry.parentPath ?? entry.path, entry.name).split(path.sep).join("/"),
    )
    .sort();
}

const routes = [];
for (const filePath of await listTsFiles("src/server")) {
  const source = await readFile(filePath, "utf8");
  for (const match of source.matchAll(
    /(\w+)\.(get|post|put|patch|delete)\(\s*"([^"]+)"/g,
  )) {
    const router = match[1];
    if (!mounts.has(router) && router !== "app") continue;
    if (match[3].includes("*")) continue;
    const prefix = mounts.get(router) ?? "";
    routes.push({
      method: match[2].toUpperCase(),
      path: (prefix + "/" + match[3]).replaceAll(/\/{2,}/g, "/"),
      source: filePath,
      line: source.slice(0, match.index).split("\n").length,
    });
  }
}
routes.sort(
  (a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method),
);
await mkdir("docs/reference", { recursive: true });
await writeFile(
  "docs/reference/routes.json",
  JSON.stringify(routes, null, 2) + "\n",
);
const routeText = [
  "# HTTP route inventory",
  "",
  "Generated automatically by `pnpm docs:reference` from literal route registrations and mounts in [`src/server/modules/index.ts`](../../src/server/modules/index.ts) and [`src/server/index.ts`](../../src/server/index.ts).",
  "",
  "See [the C4 architecture](../03-c4-architecture.md) and [security & operations](../05-security-and-operations.md) for authorization, idempotency, and encryption details.",
  "",
  `Registered concrete handlers: ${routes.length}.`,
  "",
  "| Method | Path | Handler |",
  "| --- | --- | --- |",
  ...routes.map(
    (route) =>
      `| ${route.method} | \`${route.path}\` | [${route.source.split("/").pop()}:${route.line}](../../${route.source}#L${route.line}) |`,
  ),
  "",
];
await writeFile("docs/reference/routes.md", routeText.join("\n"));

const database = new DatabaseSync(":memory:");
database.function("active_branch", () => "principal");
try {
  const migrations = [];
  for (const filename of (await readdir("drizzle"))
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    const content = (await readFile("drizzle/" + filename, "utf8")).replaceAll("\r\n", "\n");
    database.exec(content);
    migrations.push({ file: "drizzle/" + filename, sha256: sha256(content) });
  }
  const result = database
    .prepare(
      "SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all();
  const tables = [];
  for (const table of result) {
    if (!/^[a-z_]+$/.test(table.name))
      throw new Error("Unexpected schema identifier");
    const columns = database.prepare(`PRAGMA table_info(${table.name})`).all();
    const foreignKeys = database
      .prepare(`PRAGMA foreign_key_list(${table.name})`)
      .all();
    const indexes = database
      .prepare(
        "SELECT name,sql FROM sqlite_master WHERE type='index' AND tbl_name=? ORDER BY name",
      )
      .all(table.name);
    const triggers = database
      .prepare(
        "SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name=? ORDER BY name",
      )
      .all(table.name);
    tables.push({
      name: table.name,
      columns,
      foreignKeys,
      indexes,
      triggers,
      createSql: table.sql,
    });
  }
  const views = database.prepare("SELECT name,sql FROM sqlite_master WHERE type='view' ORDER BY name").all();
  await writeFile(
    "docs/reference/schema.json",
    JSON.stringify({ migrations, tables, views }, null, 2) + "\n",
  );
  const cell = (value) =>
    String(value ?? "—")
      .replaceAll("|", "\\|")
      .replaceAll("\n", " ");
  const text = [
    "# Application schema dictionary",
    "",
    "Generated automatically from all checked-in SQL migrations using a fresh in-memory SQLite database. See [the data model](../04-data-model.md) for business relationships, triggers, and transactional invariants.",
    "",
    "## Migrations",
    "",
    ...migrations.map(
      (migration) => `- [${migration.file}](../../${migration.file})`,
    ),
    "",
  ];
  for (const table of tables) {
    text.push(
      `## ${table.name}`,
      "",
      "| Column | Type | NOT NULL flag | PK position | Default |",
      "| --- | --- | --- | --- | --- |",
      ...table.columns.map(
        (column) =>
          `| \`${column.name}\` | ${cell(column.type)} | ${column.notnull ? "Yes" : "No"} | ${column.pk || "—"} | ${cell(column.dflt_value)} |`,
      ),
      "",
    );
    if (table.foreignKeys.length)
      text.push(
        "Foreign keys:",
        "",
        ...table.foreignKeys.map(
          (key) =>
            `- \`${key.from}\` → \`${key.table}.${key.to}\`; update ${key.on_update}, delete ${key.on_delete}.`,
        ),
        "",
      );
    text.push("```sql", table.createSql + ";", "```", "");
    if (table.indexes.length)
      text.push(
        "Indexes:",
        "",
        ...table.indexes.map(
          (item) =>
            `- \`${item.name}\`${item.sql ? ": `" + item.sql + "`" : " (SQLite constraint index)"}`,
        ),
        "",
      );
    if (table.triggers.length) {
      text.push("Triggers:", "");
      for (const trigger of table.triggers)
        text.push("```sql", trigger.sql + ";", "```", "");
    }
  }
  text.push("## Views", "");
  for (const view of views) text.push("### " + view.name, "", "```sql", view.sql + ";", "```", "");
  await writeFile("docs/reference/schema.md", text.join("\n"));
  console.log(
    `Generated ${routes.length} HTTP handlers and ${tables.length} application tables from ${migrations.length} migrations.`,
  );
} finally {
  database.close();
}
