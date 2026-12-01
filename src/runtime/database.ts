import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { activeBranch } from "./branch";
import { foldSearch } from "../shared/product-search";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import type { Database, PreparedStatement, QueryDatabase, Row } from "./contracts";

function sqlValue(value: unknown): SQLInputValue {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "bigint" ||
    value instanceof Uint8Array
  )
    return value;
  throw new TypeError("Unsupported SQLite parameter");
}

class Statement implements PreparedStatement {
  constructor(
    readonly database: DatabaseSync,
    readonly query: string,
    private readonly parameters: SQLInputValue[] = [],
  ) {}
  bind(...parameters: unknown[]) {
    return new Statement(this.database, this.query, parameters.map(sqlValue));
  }
  async first<T = Row>(): Promise<T | null> {
    const row = this.database.prepare(this.query).get(...this.parameters);
    return row === undefined ? null : (row as T);
  }
  execute<T = Row>() {
    return {
      results: this.database.prepare(this.query).all(...this.parameters) as T[],
    };
  }
  async all<T = Row>() {
    return this.execute<T>();
  }
  async run() {
    this.database.prepare(this.query).run(...this.parameters);
  }
}

export class SqliteDatabase implements Database {
  private readonly connection: DatabaseSync;
  constructor(private readonly filename: string) {
    this.connection = new DatabaseSync(filename, {
      enableForeignKeyConstraints: true,
    });
    try {
      this.connection.function("active_branch", activeBranch);
      this.connection.function("search_fold", { deterministic: true }, value =>
        foldSearch(String(value ?? "")));
      this.connection.exec(
        "PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL",
      );
    } catch (error) {
      this.connection.close();
      throw error;
    }
  }
  prepare(query: string) {
    return new Statement(this.connection, query);
  }

  async withReadSnapshot<T>(read: (db: QueryDatabase) => Promise<T>) {
    const reader = new DatabaseSync(this.filename, { readOnly: true });
    try {
      reader.function("active_branch", activeBranch);
      reader.exec("BEGIN");
      return await read({ prepare: (query) => new Statement(reader, query) });
    } finally {
      reader.close();
    }
  }

  private transaction<T>(work: () => T): T {
    this.connection.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.connection.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.connection.isTransaction) this.connection.exec("ROLLBACK");
      throw error;
    }
  }
  async batch(statements: PreparedStatement[]) {
    return this.transaction(() =>
      statements.map((statement) => {
        if (
          !(statement instanceof Statement) ||
          statement.database !== this.connection
        )
          throw new Error("Batch statement belongs to a different database");
        return statement.execute();
      }),
    );
  }
  migrate(directory: string) {
    const names = readdirSync(directory)
      .filter((name) => /^\d+_.+\.sql$/.test(name))
      .sort();
    if (!names.length)
      throw new Error("No SQL migrations found in " + directory);
    this.transaction(() => {
      this.connection.exec(
        "CREATE TABLE IF NOT EXISTS store_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)",
      );
      const history = this.connection
        .prepare("SELECT name,checksum FROM store_migrations ORDER BY name")
        .all();
      if (history.some((row, index) => row.name !== names[index]))
        throw new Error("Installed migrations do not match this release");
      const record = this.connection.prepare(
        "INSERT INTO store_migrations VALUES(?,?,?)",
      );
      for (const [index, name] of names.entries()) {
        const sql = readFileSync(join(directory, name), "utf8").replaceAll(
          "\r\n",
          "\n",
        );
        const checksum = createHash("sha256").update(sql).digest("hex");
        if (history[index]) {
          if (history[index].checksum !== checksum)
            throw new Error("Changed migration: " + name);
          continue;
        }
        this.connection.exec(sql);
        record.run(name, checksum, new Date().toISOString());
      }
    });
  }
  close() {
    this.connection.close();
  }
}
