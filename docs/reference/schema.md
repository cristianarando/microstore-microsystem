# Application schema dictionary

Generated automatically from all checked-in SQL migrations using a fresh in-memory SQLite database. See [the data model](../04-data-model.md) for business relationships, triggers, and transactional invariants.

## Migrations

- [drizzle/0000_initial.sql](../../drizzle/0000_initial.sql)
- [drizzle/0001_operational_updates.sql](../../drizzle/0001_operational_updates.sql)
- [drizzle/0002_production_controls.sql](../../drizzle/0002_production_controls.sql)
- [drizzle/0003_reporting_indexes.sql](../../drizzle/0003_reporting_indexes.sql)
- [drizzle/0004_self_hosted_business_controls.sql](../../drizzle/0004_self_hosted_business_controls.sql)
- [drizzle/0005_variant_options.sql](../../drizzle/0005_variant_options.sql)
- [drizzle/0006_pos_cash_received.sql](../../drizzle/0006_pos_cash_received.sql)
- [drizzle/0007_branch_location.sql](../../drizzle/0007_branch_location.sql)
- [drizzle/0008_lifecycle_controls.sql](../../drizzle/0008_lifecycle_controls.sql)
- [drizzle/0009_branches.sql](../../drizzle/0009_branches.sql)
- [drizzle/0010_register_and_inventory.sql](../../drizzle/0010_register_and_inventory.sql)
- [drizzle/0011_audit_branch.sql](../../drizzle/0011_audit_branch.sql)
- [drizzle/0012_report_ranges.sql](../../drizzle/0012_report_ranges.sql)

## account_security

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `user_id` | TEXT | No | 1 | — |
| `password_version` | INTEGER | Yes | — | 1 |
| `mfa_ciphertext` | TEXT | No | — | — |
| `mfa_enabled` | INTEGER | Yes | — | 0 |
| `mfa_last_step` | INTEGER | Yes | — | -1 |

Foreign keys:

- `user_id` → `users.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE account_security (user_id TEXT PRIMARY KEY REFERENCES users(id), password_version INTEGER NOT NULL DEFAULT 1, mfa_ciphertext TEXT, mfa_enabled INTEGER NOT NULL DEFAULT 0 CHECK(mfa_enabled IN(0,1)), mfa_last_step INTEGER NOT NULL DEFAULT -1);
```

Indexes:

- `sqlite_autoindex_account_security_1` (SQLite constraint index)

## attachments

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `expense_id` | TEXT | Yes | — | — |
| `object_key` | TEXT | Yes | — | — |
| `filename` | TEXT | Yes | — | — |
| `actor_id` | TEXT | Yes | — | — |
| `created_at` | TEXT | Yes | — | — |

Foreign keys:

- `actor_id` → `users.id`; update NO ACTION, delete NO ACTION.
- `expense_id` → `expenses.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE attachments (id TEXT PRIMARY KEY, expense_id TEXT NOT NULL REFERENCES expenses(id), object_key TEXT NOT NULL UNIQUE, filename TEXT NOT NULL, actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL);
```

Indexes:

- `sqlite_autoindex_attachments_1` (SQLite constraint index)
- `sqlite_autoindex_attachments_2` (SQLite constraint index)

## audit_logs

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `actor_id` | TEXT | No | — | — |
| `action` | TEXT | Yes | — | — |
| `entity_id` | TEXT | Yes | — | — |
| `request_id` | TEXT | Yes | — | — |
| `created_at` | TEXT | Yes | — | — |
| `branch_id` | TEXT | No | — | — |

Foreign keys:

- `branch_id` → `branches.id`; update NO ACTION, delete NO ACTION.
- `actor_id` → `users.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE audit_logs (id TEXT PRIMARY KEY, actor_id TEXT REFERENCES users(id), action TEXT NOT NULL, entity_id TEXT NOT NULL, request_id TEXT NOT NULL, created_at TEXT NOT NULL, branch_id TEXT REFERENCES branches(id));
```

Indexes:

- `audit_by_branch`: `CREATE INDEX audit_by_branch ON audit_logs(branch_id,created_at)`
- `audit_date`: `CREATE INDEX audit_date ON audit_logs(created_at)`
- `sqlite_autoindex_audit_logs_1` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER audit_immutable_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT,'IMMUTABLE_AUDIT'); END;
```

```sql
CREATE TRIGGER audit_immutable_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT,'IMMUTABLE_AUDIT'); END;
```

## backup_runs

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `status` | TEXT | Yes | — | — |
| `object_key` | TEXT | No | — | — |
| `checksum` | TEXT | No | — | — |
| `byte_size` | INTEGER | No | — | — |
| `created_at` | TEXT | Yes | — | — |
| `completed_at` | TEXT | No | — | — |
| `error_code` | TEXT | No | — | — |
| `source_version` | TEXT | Yes | — | — |

```sql
CREATE TABLE backup_runs (id TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN('RUNNING','COMPLETED','FAILED')), object_key TEXT, checksum TEXT, byte_size INTEGER, created_at TEXT NOT NULL, completed_at TEXT, error_code TEXT, source_version TEXT NOT NULL);
```

Indexes:

- `backup_date`: `CREATE INDEX backup_date ON backup_runs(created_at)`
- `sqlite_autoindex_backup_runs_1` (SQLite constraint index)

## branches

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `name` | TEXT | Yes | — | — |
| `active` | INTEGER | Yes | — | 1 |
| `address` | TEXT | Yes | — | '' |
| `whatsapp` | TEXT | Yes | — | '' |
| `hours` | TEXT | Yes | — | '' |
| `maps_url` | TEXT | Yes | — | '' |
| `maps_embed` | TEXT | Yes | — | '' |
| `pickup_enabled` | INTEGER | Yes | — | 1 |
| `delivery_enabled` | INTEGER | Yes | — | 1 |

```sql
CREATE TABLE branches (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)),
  address TEXT NOT NULL DEFAULT '', whatsapp TEXT NOT NULL DEFAULT '', hours TEXT NOT NULL DEFAULT '',
  maps_url TEXT NOT NULL DEFAULT '', maps_embed TEXT NOT NULL DEFAULT '',
  pickup_enabled INTEGER NOT NULL DEFAULT 1 CHECK(pickup_enabled IN(0,1)),
  delivery_enabled INTEGER NOT NULL DEFAULT 1 CHECK(delivery_enabled IN(0,1))
);
```

Indexes:

- `sqlite_autoindex_branches_1` (SQLite constraint index)
- `sqlite_autoindex_branches_2` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER new_branch_balances AFTER INSERT ON branches WHEN NOT EXISTS(SELECT 1 FROM restore_state) BEGIN
 INSERT INTO inventory(variant_id,branch_id) SELECT id,NEW.id FROM variants;
END;
```

## cash_movements

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `session_id` | TEXT | Yes | — | — |
| `amount` | INTEGER | Yes | — | — |
| `type` | TEXT | Yes | — | — |
| `source_id` | TEXT | Yes | — | — |
| `reason` | TEXT | Yes | — | — |
| `actor_id` | TEXT | Yes | — | — |
| `created_at` | TEXT | Yes | — | — |

Foreign keys:

- `actor_id` → `users.id`; update NO ACTION, delete NO ACTION.
- `session_id` → `cash_sessions.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE cash_movements (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES cash_sessions(id), amount INTEGER NOT NULL CHECK(amount<>0), type TEXT NOT NULL, source_id TEXT NOT NULL, reason TEXT NOT NULL, actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, UNIQUE(type,source_id));
```

Indexes:

- `sqlite_autoindex_cash_movements_1` (SQLite constraint index)
- `sqlite_autoindex_cash_movements_2` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER cash_immutable_delete BEFORE DELETE ON cash_movements BEGIN SELECT RAISE(ABORT,'IMMUTABLE_LEDGER'); END;
```

```sql
CREATE TRIGGER cash_immutable_update BEFORE UPDATE ON cash_movements BEGIN SELECT RAISE(ABORT,'IMMUTABLE_LEDGER'); END;
```

```sql
CREATE TRIGGER cash_requires_open BEFORE INSERT ON cash_movements WHEN NOT EXISTS(SELECT 1 FROM restore_state WHERE id=1) AND NOT EXISTS(SELECT 1 FROM cash_sessions WHERE id=NEW.session_id AND closed_at IS NULL) BEGIN SELECT RAISE(ABORT,'CASH_CLOSED'); END;
```

## cash_sessions

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `register_name` | TEXT | Yes | — | — |
| `user_id` | TEXT | Yes | — | — |
| `opening` | INTEGER | Yes | — | — |
| `opened_at` | TEXT | Yes | — | — |
| `closed_at` | TEXT | No | — | — |
| `counted` | INTEGER | No | — | — |
| `expected` | INTEGER | No | — | — |
| `difference` | INTEGER | No | — | — |
| `reason` | TEXT | Yes | — | '' |
| `branch_id` | TEXT | Yes | — | 'principal' |

Foreign keys:

- `user_id` → `users.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE cash_sessions (id TEXT PRIMARY KEY, register_name TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id), opening INTEGER NOT NULL CHECK(opening>=0), opened_at TEXT NOT NULL, closed_at TEXT, counted INTEGER CHECK(counted>=0), expected INTEGER, difference INTEGER, reason TEXT NOT NULL DEFAULT '', branch_id TEXT NOT NULL DEFAULT 'principal');
```

Indexes:

- `cash_sessions_branch`: `CREATE INDEX cash_sessions_branch ON cash_sessions(branch_id)`
- `one_open_register`: `CREATE UNIQUE INDEX one_open_register ON cash_sessions(branch_id,register_name) WHERE closed_at IS NULL`
- `one_open_user`: `CREATE UNIQUE INDEX one_open_user ON cash_sessions(user_id) WHERE closed_at IS NULL`
- `sqlite_autoindex_cash_sessions_1` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER cash_sessions_branch_exists BEFORE INSERT ON cash_sessions WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id) BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
```

## categories

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `name` | TEXT | Yes | — | — |

```sql
CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE);
```

Indexes:

- `sqlite_autoindex_categories_1` (SQLite constraint index)
- `sqlite_autoindex_categories_2` (SQLite constraint index)

## customers

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `name` | TEXT | Yes | — | — |
| `phone` | TEXT | Yes | — | — |
| `created_at` | TEXT | Yes | — | — |

```sql
CREATE TABLE customers (id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, created_at TEXT NOT NULL);
```

Indexes:

- `idx_customers_identity`: `CREATE INDEX idx_customers_identity ON customers(substr(phone,-8), name COLLATE NOCASE)`
- `sqlite_autoindex_customers_1` (SQLite constraint index)

## delivery_zones

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `name` | TEXT | Yes | — | — |
| `fee` | INTEGER | Yes | — | — |
| `active` | INTEGER | Yes | — | 1 |
| `branch_id` | TEXT | Yes | — | 'principal' |

```sql
CREATE TABLE delivery_zones (id TEXT PRIMARY KEY, name TEXT NOT NULL, fee INTEGER NOT NULL CHECK(fee>=0), active INTEGER NOT NULL DEFAULT 1, branch_id TEXT NOT NULL DEFAULT 'principal');
```

Indexes:

- `delivery_zones_branch`: `CREATE INDEX delivery_zones_branch ON delivery_zones(branch_id)`
- `sqlite_autoindex_delivery_zones_1` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER delivery_zones_branch_exists BEFORE INSERT ON delivery_zones WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id) BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
```

```sql
CREATE TRIGGER reassigned_zone_branch_exists BEFORE UPDATE OF branch_id ON delivery_zones
WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id AND active=1)
BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
```

## exchanges

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `return_id` | TEXT | No | 1 | — |
| `new_order_id` | TEXT | Yes | — | — |
| `credit` | INTEGER | Yes | — | — |

Foreign keys:

- `new_order_id` → `orders.id`; update NO ACTION, delete NO ACTION.
- `return_id` → `returns.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE exchanges(return_id TEXT PRIMARY KEY REFERENCES returns(id), new_order_id TEXT NOT NULL UNIQUE REFERENCES orders(id), credit INTEGER NOT NULL CHECK(credit>=0));
```

Indexes:

- `exchanges_by_replacement`: `CREATE INDEX exchanges_by_replacement ON exchanges(new_order_id)`
- `sqlite_autoindex_exchanges_1` (SQLite constraint index)
- `sqlite_autoindex_exchanges_2` (SQLite constraint index)

## expenses

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `category` | TEXT | Yes | — | — |
| `description` | TEXT | Yes | — | — |
| `amount` | INTEGER | Yes | — | — |
| `method` | TEXT | Yes | — | — |
| `paid` | INTEGER | Yes | — | — |
| `incurred_on` | TEXT | Yes | — | — |
| `actor_id` | TEXT | Yes | — | — |
| `created_at` | TEXT | Yes | — | — |
| `branch_id` | TEXT | Yes | — | 'principal' |

Foreign keys:

- `actor_id` → `users.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE expenses (id TEXT PRIMARY KEY, category TEXT NOT NULL, description TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0), method TEXT NOT NULL CHECK(method IN('CASH','BANK_TRANSFER','BANK_QR')), paid INTEGER NOT NULL CHECK(paid IN(0,1)), incurred_on TEXT NOT NULL, actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, branch_id TEXT NOT NULL DEFAULT 'principal');
```

Indexes:

- `expenses_branch`: `CREATE INDEX expenses_branch ON expenses(branch_id)`
- `expenses_date`: `CREATE INDEX expenses_date ON expenses(incurred_on)`
- `sqlite_autoindex_expenses_1` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER expenses_branch_exists BEFORE INSERT ON expenses WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id) BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
```

## external_copies

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `run_id` | TEXT | No | 1 | — |
| `status` | TEXT | Yes | — | — |
| `recorded_at` | TEXT | Yes | — | — |

```sql
CREATE TABLE external_copies(run_id TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN('RUNNING','FAILED','COMPLETED')), recorded_at TEXT NOT NULL);
```

Indexes:

- `sqlite_autoindex_external_copies_1` (SQLite constraint index)

## held_tickets

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `branch_id` | TEXT | Yes | — | — |
| `name` | TEXT | Yes | — | — |
| `items` | TEXT | Yes | — | — |
| `actor_id` | TEXT | Yes | — | — |
| `created_at` | TEXT | Yes | — | — |
| `customer_id` | TEXT | No | — | — |

Foreign keys:

- `customer_id` → `customers.id`; update NO ACTION, delete SET NULL.
- `actor_id` → `users.id`; update NO ACTION, delete NO ACTION.
- `branch_id` → `branches.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE held_tickets (
 id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches(id), name TEXT NOT NULL, items TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL
);
```

Indexes:

- `sqlite_autoindex_held_tickets_1` (SQLite constraint index)

## idempotency

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `scope` | TEXT | Yes | 1 | — |
| `key` | TEXT | Yes | 2 | — |
| `request_hash` | TEXT | Yes | — | — |
| `response` | TEXT | Yes | — | — |
| `created_at` | TEXT | Yes | — | — |

```sql
CREATE TABLE idempotency (scope TEXT NOT NULL, key TEXT NOT NULL, request_hash TEXT NOT NULL, response TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(scope,key));
```

Indexes:

- `sqlite_autoindex_idempotency_1` (SQLite constraint index)

## import_jobs

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `row_count` | INTEGER | Yes | — | — |
| `status` | TEXT | Yes | — | — |
| `actor_id` | TEXT | Yes | — | — |
| `created_at` | TEXT | Yes | — | — |
| `branch_id` | TEXT | Yes | — | 'principal' |

Foreign keys:

- `actor_id` → `users.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE import_jobs (id TEXT PRIMARY KEY, row_count INTEGER NOT NULL, status TEXT NOT NULL CHECK(status='COMPLETED'), actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, branch_id TEXT NOT NULL DEFAULT 'principal');
```

Indexes:

- `import_jobs_branch`: `CREATE INDEX import_jobs_branch ON import_jobs(branch_id)`
- `sqlite_autoindex_import_jobs_1` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER import_jobs_branch_exists BEFORE INSERT ON import_jobs WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id) BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
```

## inventory

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `variant_id` | TEXT | Yes | 1 | — |
| `on_hand` | INTEGER | Yes | — | 0 |
| `reserved` | INTEGER | Yes | — | 0 |
| `avg_cost` | INTEGER | No | — | — |
| `branch_id` | TEXT | Yes | 2 | 'principal' |
| `offered` | INTEGER | Yes | — | 1 |
| `available_today` | INTEGER | Yes | — | 1 |

Foreign keys:

- `branch_id` → `branches.id`; update NO ACTION, delete NO ACTION.
- `variant_id` → `variants.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE inventory (
 variant_id TEXT NOT NULL REFERENCES variants(id), on_hand INTEGER NOT NULL DEFAULT 0 CHECK(on_hand BETWEEN 0 AND 1000000000),
 reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved BETWEEN 0 AND on_hand), avg_cost INTEGER CHECK(avg_cost>=0),
 branch_id TEXT NOT NULL DEFAULT 'principal' REFERENCES branches(id),
 offered INTEGER NOT NULL DEFAULT 1 CHECK(offered IN(0,1)), available_today INTEGER NOT NULL DEFAULT 1 CHECK(available_today IN(0,1)),
 PRIMARY KEY(variant_id,branch_id)
);
```

Indexes:

- `sqlite_autoindex_inventory_1` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER other_branch_balances AFTER INSERT ON inventory WHEN NOT EXISTS(SELECT 1 FROM restore_state) BEGIN
 INSERT OR IGNORE INTO inventory(variant_id,branch_id) SELECT NEW.variant_id,id FROM branches WHERE id<>NEW.branch_id;
END;
```

## inventory_movements

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `variant_id` | TEXT | Yes | — | — |
| `delta` | INTEGER | Yes | — | — |
| `reserve_delta` | INTEGER | Yes | — | 0 |
| `type` | TEXT | Yes | — | — |
| `source_id` | TEXT | Yes | — | — |
| `reason` | TEXT | Yes | — | — |
| `unit_cost` | INTEGER | No | — | — |
| `actor_id` | TEXT | No | — | — |
| `created_at` | TEXT | Yes | — | — |
| `branch_id` | TEXT | Yes | — | 'principal' |

Foreign keys:

- `actor_id` → `users.id`; update NO ACTION, delete NO ACTION.
- `variant_id` → `variants.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE inventory_movements (id TEXT PRIMARY KEY, variant_id TEXT NOT NULL REFERENCES variants(id), delta INTEGER NOT NULL, reserve_delta INTEGER NOT NULL DEFAULT 0, type TEXT NOT NULL, source_id TEXT NOT NULL, reason TEXT NOT NULL, unit_cost INTEGER, actor_id TEXT REFERENCES users(id), created_at TEXT NOT NULL, branch_id TEXT NOT NULL DEFAULT 'principal', UNIQUE(variant_id,type,source_id));
```

Indexes:

- `inventory_movements_branch`: `CREATE INDEX inventory_movements_branch ON inventory_movements(branch_id)`
- `movements_variant`: `CREATE INDEX movements_variant ON inventory_movements(variant_id,created_at)`
- `sqlite_autoindex_inventory_movements_1` (SQLite constraint index)
- `sqlite_autoindex_inventory_movements_2` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER inventory_movements_branch_exists BEFORE INSERT ON inventory_movements WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id) BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
```

```sql
CREATE TRIGGER movements_immutable_delete BEFORE DELETE ON inventory_movements BEGIN SELECT RAISE(ABORT,'IMMUTABLE_LEDGER'); END;
```

```sql
CREATE TRIGGER movements_immutable_update BEFORE UPDATE ON inventory_movements BEGIN SELECT RAISE(ABORT,'IMMUTABLE_LEDGER'); END;
```

## mfa_enrollments

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `user_id` | TEXT | No | 1 | — |
| `ciphertext` | TEXT | Yes | — | — |
| `expires_at` | TEXT | Yes | — | — |

Foreign keys:

- `user_id` → `users.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE mfa_enrollments (user_id TEXT PRIMARY KEY REFERENCES users(id), ciphertext TEXT NOT NULL, expires_at TEXT NOT NULL);
```

Indexes:

- `sqlite_autoindex_mfa_enrollments_1` (SQLite constraint index)

## operational_checks

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `kind` | TEXT | Yes | — | — |
| `result` | TEXT | Yes | — | — |
| `created_at` | TEXT | Yes | — | — |

```sql
CREATE TABLE operational_checks (id TEXT PRIMARY KEY, kind TEXT NOT NULL, result TEXT NOT NULL, created_at TEXT NOT NULL);
```

Indexes:

- `sqlite_autoindex_operational_checks_1` (SQLite constraint index)

## order_history

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `order_id` | TEXT | Yes | — | — |
| `from_status` | TEXT | No | — | — |
| `to_status` | TEXT | Yes | — | — |
| `reason` | TEXT | Yes | — | '' |
| `actor_id` | TEXT | No | — | — |
| `created_at` | TEXT | Yes | — | — |

Foreign keys:

- `actor_id` → `users.id`; update NO ACTION, delete NO ACTION.
- `order_id` → `orders.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE order_history (id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), from_status TEXT, to_status TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', actor_id TEXT REFERENCES users(id), created_at TEXT NOT NULL);
```

Indexes:

- `sqlite_autoindex_order_history_1` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER history_immutable_delete BEFORE DELETE ON order_history BEGIN SELECT RAISE(ABORT,'IMMUTABLE_HISTORY'); END;
```

```sql
CREATE TRIGGER history_immutable_update BEFORE UPDATE ON order_history BEGIN SELECT RAISE(ABORT,'IMMUTABLE_HISTORY'); END;
```

## order_items

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `order_id` | TEXT | Yes | — | — |
| `variant_id` | TEXT | Yes | — | — |
| `name` | TEXT | Yes | — | — |
| `sku` | TEXT | Yes | — | — |
| `attributes` | TEXT | Yes | — | — |
| `quantity` | INTEGER | Yes | — | — |
| `unit_price` | INTEGER | Yes | — | — |
| `line_discount` | INTEGER | Yes | — | 0 |
| `unit_cost` | INTEGER | No | — | — |
| `returned` | INTEGER | Yes | — | 0 |
| `counted` | INTEGER | Yes | — | 1 |

Foreign keys:

- `variant_id` → `variants.id`; update NO ACTION, delete NO ACTION.
- `order_id` → `orders.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE order_items (id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), variant_id TEXT NOT NULL REFERENCES variants(id), name TEXT NOT NULL, sku TEXT NOT NULL, attributes TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0), unit_price INTEGER NOT NULL CHECK(unit_price>=0), line_discount INTEGER NOT NULL DEFAULT 0 CHECK(line_discount>=0 AND line_discount<=quantity*unit_price), unit_cost INTEGER CHECK(unit_cost>=0), returned INTEGER NOT NULL DEFAULT 0 CHECK(returned>=0 AND returned<=quantity), counted INTEGER NOT NULL DEFAULT 1 CHECK(counted IN(0,1)), UNIQUE(order_id,variant_id));
```

Indexes:

- `items_order`: `CREATE INDEX items_order ON order_items(order_id)`
- `sales_by_variant`: `CREATE INDEX sales_by_variant ON order_items(variant_id,order_id)`
- `sqlite_autoindex_order_items_1` (SQLite constraint index)
- `sqlite_autoindex_order_items_2` (SQLite constraint index)

## orders

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `code` | TEXT | Yes | — | — |
| `channel` | TEXT | Yes | — | — |
| `status` | TEXT | Yes | — | — |
| `customer_id` | TEXT | No | — | — |
| `customer_name` | TEXT | Yes | — | 'Cliente ocasional' |
| `customer_phone` | TEXT | Yes | — | '' |
| `delivery_type` | TEXT | Yes | — | — |
| `address` | TEXT | Yes | — | '' |
| `delivery_fee` | INTEGER | Yes | — | 0 |
| `total` | INTEGER | Yes | — | — |
| `discount` | INTEGER | Yes | — | 0 |
| `tracking_hash` | TEXT | No | — | — |
| `tracking_url` | TEXT | No | — | — |
| `notes` | TEXT | Yes | — | '' |
| `actor_id` | TEXT | No | — | — |
| `version` | INTEGER | Yes | — | 1 |
| `created_at` | TEXT | Yes | — | — |
| `fulfilled_at` | TEXT | No | — | — |
| `delivery_zone_id` | TEXT | No | — | — |
| `delivery_zone_name` | TEXT | No | — | — |
| `branch_id` | TEXT | Yes | — | 'principal' |
| `cash_received` | INTEGER | No | — | — |
| `session_id` | TEXT | No | — | — |

Foreign keys:

- `session_id` → `cash_sessions.id`; update NO ACTION, delete NO ACTION.
- `delivery_zone_id` → `delivery_zones.id`; update NO ACTION, delete NO ACTION.
- `actor_id` → `users.id`; update NO ACTION, delete NO ACTION.
- `customer_id` → `customers.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE orders (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, channel TEXT NOT NULL CHECK(channel IN('ONLINE','POS')), status TEXT NOT NULL CHECK(status IN('PENDING_CONFIRMATION','CONFIRMED','READY','OUT_FOR_DELIVERY','FULFILLED','CANCELLED')), customer_id TEXT REFERENCES customers(id), customer_name TEXT NOT NULL DEFAULT 'Cliente ocasional', customer_phone TEXT NOT NULL DEFAULT '', delivery_type TEXT NOT NULL CHECK(delivery_type IN('PICKUP','DELIVERY')), address TEXT NOT NULL DEFAULT '', delivery_fee INTEGER NOT NULL DEFAULT 0 CHECK(delivery_fee>=0), total INTEGER NOT NULL CHECK(total>=0), discount INTEGER NOT NULL DEFAULT 0 CHECK(discount>=0), tracking_hash TEXT UNIQUE, tracking_url TEXT, notes TEXT NOT NULL DEFAULT '', actor_id TEXT REFERENCES users(id), version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, fulfilled_at TEXT, delivery_zone_id TEXT REFERENCES delivery_zones(id), delivery_zone_name TEXT, branch_id TEXT NOT NULL DEFAULT 'principal', cash_received INTEGER CHECK(cash_received IS NULL OR (channel='POS' AND cash_received>=0)), session_id TEXT REFERENCES cash_sessions(id));
```

Indexes:

- `orders_branch`: `CREATE INDEX orders_branch ON orders(branch_id)`
- `orders_customer_branch`: `CREATE INDEX orders_customer_branch ON orders(customer_id,branch_id)`
- `orders_date`: `CREATE INDEX orders_date ON orders(created_at)`
- `orders_fulfilled_date`: `CREATE INDEX orders_fulfilled_date ON orders(fulfilled_at) WHERE status='FULFILLED'`
- `orders_status`: `CREATE INDEX orders_status ON orders(status,created_at)`
- `sqlite_autoindex_orders_1` (SQLite constraint index)
- `sqlite_autoindex_orders_2` (SQLite constraint index)
- `sqlite_autoindex_orders_3` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER order_no_delete BEFORE DELETE ON orders BEGIN SELECT RAISE(ABORT,'IMMUTABLE_ORDER'); END;
```

```sql
CREATE TRIGGER orders_branch_exists BEFORE INSERT ON orders WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id) BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
```

## password_resets

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `token_hash` | TEXT | No | 1 | — |
| `user_id` | TEXT | Yes | — | — |
| `expires_at` | TEXT | Yes | — | — |
| `used` | INTEGER | Yes | — | 0 |

Foreign keys:

- `user_id` → `users.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE password_resets (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0 CHECK(used IN(0,1)));
```

Indexes:

- `resets_expiry`: `CREATE INDEX resets_expiry ON password_resets(expires_at)`
- `sqlite_autoindex_password_resets_1` (SQLite constraint index)

## payments

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `order_id` | TEXT | Yes | — | — |
| `method` | TEXT | Yes | — | — |
| `amount` | INTEGER | Yes | — | — |
| `reference` | TEXT | No | — | — |
| `actor_id` | TEXT | Yes | — | — |
| `confirmed_at` | TEXT | Yes | — | — |

Foreign keys:

- `actor_id` → `users.id`; update NO ACTION, delete NO ACTION.
- `order_id` → `orders.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE "payments" (
 id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id),
 method TEXT NOT NULL CHECK(method IN('CASH','BANK_TRANSFER','BANK_QR')), amount INTEGER NOT NULL CHECK(amount>=0),
 reference TEXT, actor_id TEXT NOT NULL REFERENCES users(id), confirmed_at TEXT NOT NULL, UNIQUE(order_id,method)
);
```

Indexes:

- `payment_reference_unique`: `CREATE UNIQUE INDEX payment_reference_unique ON payments(method,reference) WHERE reference IS NOT NULL AND reference<>'' AND method<>'CASH'`
- `payments_date`: `CREATE INDEX payments_date ON payments(confirmed_at)`
- `sqlite_autoindex_payments_1` (SQLite constraint index)
- `sqlite_autoindex_payments_2` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER payments_immutable_delete BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PAYMENT'); END;
```

```sql
CREATE TRIGGER payments_immutable_update BEFORE UPDATE ON payments BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PAYMENT'); END;
```

## products

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `name` | TEXT | Yes | — | — |
| `description` | TEXT | Yes | — | '' |
| `category_id` | TEXT | No | — | — |
| `published` | INTEGER | Yes | — | 1 |
| `image_key` | TEXT | No | — | — |
| `archived` | INTEGER | Yes | — | 0 |
| `version` | INTEGER | Yes | — | 1 |
| `created_at` | TEXT | Yes | — | — |
| `counted` | INTEGER | Yes | — | 1 |

Foreign keys:

- `category_id` → `categories.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', category_id TEXT REFERENCES categories(id), published INTEGER NOT NULL DEFAULT 1 CHECK(published IN(0,1)), image_key TEXT, archived INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, counted INTEGER NOT NULL DEFAULT 1 CHECK(counted IN(0,1)));
```

Indexes:

- `sqlite_autoindex_products_1` (SQLite constraint index)

## purchase_items

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `purchase_id` | TEXT | Yes | — | — |
| `variant_id` | TEXT | Yes | — | — |
| `quantity` | INTEGER | Yes | — | — |
| `received` | INTEGER | Yes | — | 0 |
| `cost` | INTEGER | Yes | — | — |

Foreign keys:

- `variant_id` → `variants.id`; update NO ACTION, delete NO ACTION.
- `purchase_id` → `purchases.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE purchase_items (id TEXT PRIMARY KEY, purchase_id TEXT NOT NULL REFERENCES purchases(id), variant_id TEXT NOT NULL REFERENCES variants(id), quantity INTEGER NOT NULL CHECK(quantity>0), received INTEGER NOT NULL DEFAULT 0 CHECK(received>=0 AND received<=quantity), cost INTEGER NOT NULL CHECK(cost>=0));
```

Indexes:

- `inbound_purchase_lines`: `CREATE INDEX inbound_purchase_lines ON purchase_items(variant_id,purchase_id)`
- `sqlite_autoindex_purchase_items_1` (SQLite constraint index)

## purchase_receipts

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `purchase_item_id` | TEXT | Yes | — | — |
| `quantity` | INTEGER | Yes | — | — |
| `cost` | INTEGER | Yes | — | — |
| `actor_id` | TEXT | Yes | — | — |
| `created_at` | TEXT | Yes | — | — |

Foreign keys:

- `actor_id` → `users.id`; update NO ACTION, delete NO ACTION.
- `purchase_item_id` → `purchase_items.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE purchase_receipts (id TEXT PRIMARY KEY, purchase_item_id TEXT NOT NULL REFERENCES purchase_items(id), quantity INTEGER NOT NULL CHECK(quantity>0), cost INTEGER NOT NULL CHECK(cost>=0), actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL);
```

Indexes:

- `sqlite_autoindex_purchase_receipts_1` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER receipts_no_delete BEFORE DELETE ON purchase_receipts BEGIN SELECT RAISE(ABORT,'IMMUTABLE_RECEIPT'); END;
```

```sql
CREATE TRIGGER receipts_no_update BEFORE UPDATE ON purchase_receipts BEGIN SELECT RAISE(ABORT,'IMMUTABLE_RECEIPT'); END;
```

## purchases

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `supplier_id` | TEXT | Yes | — | — |
| `status` | TEXT | Yes | — | 'ORDERED' |
| `version` | INTEGER | Yes | — | 1 |
| `created_at` | TEXT | Yes | — | — |
| `branch_id` | TEXT | Yes | — | 'principal' |

Foreign keys:

- `supplier_id` → `suppliers.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE purchases (id TEXT PRIMARY KEY, supplier_id TEXT NOT NULL REFERENCES suppliers(id), status TEXT NOT NULL DEFAULT 'ORDERED' CHECK(status IN('ORDERED','PARTIALLY_RECEIVED','RECEIVED','CANCELLED_REMAINDER')), version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, branch_id TEXT NOT NULL DEFAULT 'principal');
```

Indexes:

- `purchases_branch`: `CREATE INDEX purchases_branch ON purchases(branch_id)`
- `sqlite_autoindex_purchases_1` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER purchases_branch_exists BEFORE INSERT ON purchases WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id) BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
```

## rate_limits

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `key` | TEXT | No | 1 | — |
| `count` | INTEGER | Yes | — | — |
| `reset_at` | INTEGER | Yes | — | — |

```sql
CREATE TABLE rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL);
```

Indexes:

- `sqlite_autoindex_rate_limits_1` (SQLite constraint index)

## recovery_codes

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `user_id` | TEXT | Yes | 1 | — |
| `code_hash` | TEXT | Yes | 2 | — |
| `used` | INTEGER | Yes | — | 0 |

Foreign keys:

- `user_id` → `users.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE recovery_codes (user_id TEXT NOT NULL REFERENCES users(id), code_hash TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0 CHECK(used IN(0,1)), PRIMARY KEY(user_id,code_hash));
```

Indexes:

- `sqlite_autoindex_recovery_codes_1` (SQLite constraint index)

## refund_details

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `refund_id` | TEXT | No | 1 | — |
| `reference` | TEXT | No | — | — |
| `note` | TEXT | Yes | — | '' |

Foreign keys:

- `refund_id` → `refunds.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE refund_details (refund_id TEXT PRIMARY KEY REFERENCES refunds(id), reference TEXT, note TEXT NOT NULL DEFAULT '');
```

Indexes:

- `sqlite_autoindex_refund_details_1` (SQLite constraint index)

## refunds

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `return_id` | TEXT | No | — | — |
| `order_id` | TEXT | No | — | — |
| `amount` | INTEGER | Yes | — | — |
| `method` | TEXT | Yes | — | — |
| `actor_id` | TEXT | Yes | — | — |
| `created_at` | TEXT | Yes | — | — |

Foreign keys:

- `actor_id` → `users.id`; update NO ACTION, delete NO ACTION.
- `order_id` → `orders.id`; update NO ACTION, delete NO ACTION.
- `return_id` → `returns.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE refunds (id TEXT PRIMARY KEY, return_id TEXT REFERENCES returns(id) UNIQUE, order_id TEXT REFERENCES orders(id), amount INTEGER NOT NULL CHECK(amount>0), method TEXT NOT NULL CHECK(method IN('CASH','BANK_TRANSFER','BANK_QR')), actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, CHECK((return_id IS NULL)<>(order_id IS NULL)));
```

Indexes:

- `one_cancellation_refund`: `CREATE UNIQUE INDEX one_cancellation_refund ON refunds(order_id) WHERE order_id IS NOT NULL`
- `refunds_date`: `CREATE INDEX refunds_date ON refunds(created_at)`
- `sqlite_autoindex_refunds_1` (SQLite constraint index)
- `sqlite_autoindex_refunds_2` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER refunds_no_delete BEFORE DELETE ON refunds BEGIN SELECT RAISE(ABORT,'IMMUTABLE_REFUND'); END;
```

```sql
CREATE TRIGGER refunds_no_update BEFORE UPDATE ON refunds BEGIN SELECT RAISE(ABORT,'IMMUTABLE_REFUND'); END;
```

## restore_state

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | INTEGER | No | 1 | — |
| `job_id` | TEXT | Yes | — | — |
| `snapshot_key` | TEXT | Yes | — | — |
| `row_offset` | INTEGER | Yes | — | 0 |
| `created_at` | TEXT | Yes | — | — |

```sql
CREATE TABLE restore_state (id INTEGER PRIMARY KEY CHECK(id=1), job_id TEXT NOT NULL UNIQUE, snapshot_key TEXT NOT NULL, row_offset INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
```

Indexes:

- `sqlite_autoindex_restore_state_1` (SQLite constraint index)

## returns

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `order_id` | TEXT | Yes | — | — |
| `item_id` | TEXT | Yes | — | — |
| `quantity` | INTEGER | Yes | — | — |
| `restock` | INTEGER | Yes | — | — |
| `amount` | INTEGER | Yes | — | — |
| `reason` | TEXT | Yes | — | — |
| `actor_id` | TEXT | Yes | — | — |
| `created_at` | TEXT | Yes | — | — |

Foreign keys:

- `actor_id` → `users.id`; update NO ACTION, delete NO ACTION.
- `item_id` → `order_items.id`; update NO ACTION, delete NO ACTION.
- `order_id` → `orders.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE returns (id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), item_id TEXT NOT NULL REFERENCES order_items(id), quantity INTEGER NOT NULL CHECK(quantity>0), restock INTEGER NOT NULL CHECK(restock IN(0,1)), amount INTEGER NOT NULL CHECK(amount>=0), reason TEXT NOT NULL, actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL);
```

Indexes:

- `returns_by_order`: `CREATE INDEX returns_by_order ON returns(order_id)`
- `returns_date`: `CREATE INDEX returns_date ON returns(created_at)`
- `sqlite_autoindex_returns_1` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER returns_no_delete BEFORE DELETE ON returns BEGIN SELECT RAISE(ABORT,'IMMUTABLE_RETURN'); END;
```

```sql
CREATE TRIGGER returns_no_update BEFORE UPDATE ON returns BEGIN SELECT RAISE(ABORT,'IMMUTABLE_RETURN'); END;
```

## session_details

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `token_hash` | TEXT | No | 1 | — |
| `public_id` | TEXT | Yes | — | — |
| `created_at` | TEXT | Yes | — | — |
| `agent` | TEXT | Yes | — | — |

Foreign keys:

- `token_hash` → `sessions.token_hash`; update NO ACTION, delete CASCADE.

```sql
CREATE TABLE session_details (token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE, public_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, agent TEXT NOT NULL);
```

Indexes:

- `sqlite_autoindex_session_details_1` (SQLite constraint index)
- `sqlite_autoindex_session_details_2` (SQLite constraint index)

## sessions

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `token_hash` | TEXT | No | 1 | — |
| `user_id` | TEXT | Yes | — | — |
| `expires_at` | TEXT | Yes | — | — |

Foreign keys:

- `user_id` → `users.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL);
```

Indexes:

- `sessions_expiry`: `CREATE INDEX sessions_expiry ON sessions(expires_at)`
- `sqlite_autoindex_sessions_1` (SQLite constraint index)

## staff_branches

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `user_id` | TEXT | Yes | 1 | — |
| `branch_id` | TEXT | Yes | 2 | — |

Foreign keys:

- `branch_id` → `branches.id`; update NO ACTION, delete NO ACTION.
- `user_id` → `users.id`; update NO ACTION, delete CASCADE.

```sql
CREATE TABLE staff_branches(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, branch_id TEXT NOT NULL REFERENCES branches(id), PRIMARY KEY(user_id,branch_id));
```

Indexes:

- `sqlite_autoindex_staff_branches_1` (SQLite constraint index)

## stock_counts

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `branch_id` | TEXT | Yes | — | — |
| `variant_id` | TEXT | Yes | — | — |
| `baseline` | INTEGER | Yes | — | — |
| `counted` | INTEGER | No | — | — |
| `actor_id` | TEXT | Yes | — | — |
| `created_at` | TEXT | Yes | — | — |
| `applied_at` | TEXT | No | — | — |

Foreign keys:

- `actor_id` → `users.id`; update NO ACTION, delete NO ACTION.
- `variant_id` → `variants.id`; update NO ACTION, delete NO ACTION.
- `branch_id` → `branches.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE stock_counts (
 id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches(id), variant_id TEXT NOT NULL REFERENCES variants(id),
 baseline INTEGER NOT NULL, counted INTEGER CHECK(counted>=0), actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, applied_at TEXT
);
```

Indexes:

- `sqlite_autoindex_stock_counts_1` (SQLite constraint index)

## store_config

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | INTEGER | No | 1 | — |
| `name` | TEXT | Yes | — | — |
| `whatsapp` | TEXT | Yes | — | '' |
| `address` | TEXT | Yes | — | '' |
| `hours` | TEXT | Yes | — | '' |
| `currency` | TEXT | Yes | — | 'BOB' |
| `primary_color` | TEXT | Yes | — | '#23634c' |
| `logo_key` | TEXT | No | — | — |
| `qr_key` | TEXT | No | — | — |
| `privacy` | TEXT | Yes | — | '' |
| `terms` | TEXT | Yes | — | '' |
| `version` | INTEGER | Yes | — | 1 |
| `pickup_enabled` | INTEGER | Yes | — | 1 |
| `delivery_enabled` | INTEGER | Yes | — | 1 |
| `payment_cash` | INTEGER | Yes | — | 1 |
| `payment_transfer` | INTEGER | Yes | — | 1 |
| `payment_qr` | INTEGER | Yes | — | 1 |
| `maintenance_mode` | INTEGER | Yes | — | 0 |
| `pending_expiry_hours` | INTEGER | Yes | — | 48 |
| `maps_url` | TEXT | Yes | — | '' |
| `maps_embed` | TEXT | Yes | — | '' |
| `catalog_enabled` | INTEGER | Yes | — | 1 |
| `orders_enabled` | INTEGER | Yes | — | 1 |
| `pos_enabled` | INTEGER | Yes | — | 1 |

```sql
CREATE TABLE store_config (id INTEGER PRIMARY KEY CHECK(id=1), name TEXT NOT NULL, whatsapp TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', hours TEXT NOT NULL DEFAULT '', currency TEXT NOT NULL DEFAULT 'BOB' CHECK(currency='BOB'), primary_color TEXT NOT NULL DEFAULT '#23634c', logo_key TEXT, qr_key TEXT, privacy TEXT NOT NULL DEFAULT '', terms TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1, pickup_enabled INTEGER NOT NULL DEFAULT 1 CHECK(pickup_enabled IN(0,1)), delivery_enabled INTEGER NOT NULL DEFAULT 1 CHECK(delivery_enabled IN(0,1)), payment_cash INTEGER NOT NULL DEFAULT 1 CHECK(payment_cash IN(0,1)), payment_transfer INTEGER NOT NULL DEFAULT 1 CHECK(payment_transfer IN(0,1)), payment_qr INTEGER NOT NULL DEFAULT 1 CHECK(payment_qr IN(0,1)), maintenance_mode INTEGER NOT NULL DEFAULT 0 CHECK(maintenance_mode IN(0,1)), pending_expiry_hours INTEGER NOT NULL DEFAULT 48 CHECK(pending_expiry_hours BETWEEN 1 AND 720), maps_url TEXT NOT NULL DEFAULT '', maps_embed TEXT NOT NULL DEFAULT '', catalog_enabled INTEGER NOT NULL DEFAULT 1 CHECK(catalog_enabled IN(0,1)), orders_enabled INTEGER NOT NULL DEFAULT 1 CHECK(orders_enabled IN(0,1)), pos_enabled INTEGER NOT NULL DEFAULT 1 CHECK(pos_enabled IN(0,1)));
```

Triggers:

```sql
CREATE TRIGGER principal_contact_insert AFTER INSERT ON store_config BEGIN
 UPDATE branches SET address=NEW.address,whatsapp=NEW.whatsapp,hours=NEW.hours,maps_url=NEW.maps_url,maps_embed=NEW.maps_embed,
 pickup_enabled=NEW.pickup_enabled,delivery_enabled=NEW.delivery_enabled WHERE id='principal';
END;
```

```sql
CREATE TRIGGER principal_contact_update AFTER UPDATE OF address,whatsapp,hours,maps_url,maps_embed ON store_config BEGIN
 UPDATE branches SET address=NEW.address,whatsapp=NEW.whatsapp,hours=NEW.hours,maps_url=NEW.maps_url,maps_embed=NEW.maps_embed WHERE id='principal';
END;
```

## suppliers

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `name` | TEXT | Yes | — | — |
| `phone` | TEXT | Yes | — | '' |
| `notes` | TEXT | Yes | — | '' |
| `active` | INTEGER | Yes | — | 1 |

```sql
CREATE TABLE suppliers (id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)));
```

Indexes:

- `sqlite_autoindex_suppliers_1` (SQLite constraint index)

## transaction_guards

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `ok` | INTEGER | Yes | — | — |

```sql
CREATE TABLE transaction_guards (ok INTEGER NOT NULL CHECK(ok=1));
```

## transfers

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `origin` | TEXT | Yes | — | — |
| `destination` | TEXT | Yes | — | — |
| `variant_id` | TEXT | Yes | — | — |
| `quantity` | INTEGER | Yes | — | — |
| `unit_cost` | INTEGER | No | — | — |
| `dispatched_by` | TEXT | Yes | — | — |
| `dispatched_at` | TEXT | Yes | — | — |
| `received_by` | TEXT | No | — | — |
| `received_at` | TEXT | No | — | — |

Foreign keys:

- `received_by` → `users.id`; update NO ACTION, delete NO ACTION.
- `dispatched_by` → `users.id`; update NO ACTION, delete NO ACTION.
- `variant_id` → `variants.id`; update NO ACTION, delete NO ACTION.
- `destination` → `branches.id`; update NO ACTION, delete NO ACTION.
- `origin` → `branches.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE transfers (
 id TEXT PRIMARY KEY, origin TEXT NOT NULL REFERENCES branches(id), destination TEXT NOT NULL REFERENCES branches(id),
 variant_id TEXT NOT NULL REFERENCES variants(id), quantity INTEGER NOT NULL CHECK(quantity>0), unit_cost INTEGER,
 dispatched_by TEXT NOT NULL REFERENCES users(id), dispatched_at TEXT NOT NULL, received_by TEXT REFERENCES users(id), received_at TEXT,
 CHECK(origin<>destination)
);
```

Indexes:

- `inbound_transfers`: `CREATE INDEX inbound_transfers ON transfers(destination,variant_id) WHERE received_at IS NULL`
- `sqlite_autoindex_transfers_1` (SQLite constraint index)

## users

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `name` | TEXT | Yes | — | — |
| `email` | TEXT | Yes | — | — |
| `password_hash` | TEXT | Yes | — | — |
| `role` | TEXT | Yes | — | — |
| `active` | INTEGER | Yes | — | 1 |
| `created_at` | TEXT | Yes | — | — |

```sql
CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('OWNER','ADMIN','SELLER','INVENTORY')), active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)), created_at TEXT NOT NULL);
```

Indexes:

- `sqlite_autoindex_users_1` (SQLite constraint index)
- `sqlite_autoindex_users_2` (SQLite constraint index)

Triggers:

```sql
CREATE TRIGGER staff_first_branch AFTER INSERT ON users WHEN NOT EXISTS(SELECT 1 FROM restore_state) BEGIN
 INSERT INTO staff_branches VALUES(NEW.id,'principal');
END;
```

```sql
CREATE TRIGGER user_security_create AFTER INSERT ON users BEGIN INSERT INTO account_security(user_id) VALUES(NEW.id); END;
```

## variants

| Column | Type | NOT NULL flag | PK position | Default |
| --- | --- | --- | --- | --- |
| `id` | TEXT | No | 1 | — |
| `product_id` | TEXT | Yes | — | — |
| `sku` | TEXT | Yes | — | — |
| `attributes` | TEXT | Yes | — | 'Única' |
| `barcode` | TEXT | No | — | — |
| `price` | INTEGER | Yes | — | — |
| `minimum` | INTEGER | Yes | — | 3 |
| `version` | INTEGER | Yes | — | 1 |
| `active` | INTEGER | Yes | — | 1 |
| `options_json` | TEXT | No | — | — |
| `option_key` | TEXT | No | — | — |

Foreign keys:

- `product_id` → `products.id`; update NO ACTION, delete NO ACTION.

```sql
CREATE TABLE variants (id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), sku TEXT NOT NULL UNIQUE, attributes TEXT NOT NULL DEFAULT 'Única', barcode TEXT, price INTEGER NOT NULL CHECK(price>=0 AND price<=100000000), minimum INTEGER NOT NULL DEFAULT 3 CHECK(minimum>=0), version INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)), options_json TEXT CHECK(options_json IS NULL OR json_valid(options_json)), option_key TEXT, UNIQUE(product_id,attributes));
```

Indexes:

- `sqlite_autoindex_variants_1` (SQLite constraint index)
- `sqlite_autoindex_variants_2` (SQLite constraint index)
- `sqlite_autoindex_variants_3` (SQLite constraint index)
- `variants_product`: `CREATE INDEX variants_product ON variants(product_id,active)`
- `variants_product_options`: `CREATE UNIQUE INDEX variants_product_options ON variants(product_id,option_key) WHERE option_key IS NOT NULL`

## Views

### branch_attachments

```sql
CREATE VIEW branch_attachments AS SELECT * FROM attachments WHERE expense_id IN (SELECT id FROM branch_expenses);
```

### branch_cash_sessions

```sql
CREATE VIEW branch_cash_sessions AS SELECT * FROM cash_sessions WHERE branch_id=active_branch() OR active_branch()='*';
```

### branch_customers

```sql
CREATE VIEW branch_customers AS SELECT c.* FROM customers c WHERE
 EXISTS(SELECT 1 FROM branch_orders o WHERE o.customer_id=c.id) OR
 (active_branch() IN ('principal','*') AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.customer_id=c.id));
```

### branch_delivery_zones

```sql
CREATE VIEW branch_delivery_zones AS SELECT * FROM delivery_zones WHERE branch_id=active_branch() OR active_branch()='*';
```

### branch_expenses

```sql
CREATE VIEW branch_expenses AS SELECT * FROM expenses WHERE branch_id=active_branch() OR active_branch()='*';
```

### branch_import_jobs

```sql
CREATE VIEW branch_import_jobs AS SELECT * FROM import_jobs WHERE branch_id=active_branch() OR active_branch()='*';
```

### branch_inventory

```sql
CREATE VIEW branch_inventory AS SELECT i.*,p.counted,
 CASE WHEN i.offered=0 OR i.available_today=0 THEN 0 WHEN p.counted=0 THEN 10000 ELSE i.on_hand-i.reserved END AS available
 FROM inventory i JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id WHERE branch_id=active_branch() OR active_branch()='*';
```

### branch_inventory_movements

```sql
CREATE VIEW branch_inventory_movements AS SELECT * FROM inventory_movements WHERE branch_id=active_branch() OR active_branch()='*';
```

### branch_orders

```sql
CREATE VIEW branch_orders AS SELECT * FROM orders WHERE branch_id=active_branch() OR active_branch()='*';
```

### branch_payments

```sql
CREATE VIEW branch_payments AS SELECT * FROM payments WHERE order_id IN (SELECT id FROM branch_orders);
```

### branch_purchase_items

```sql
CREATE VIEW branch_purchase_items AS SELECT * FROM purchase_items WHERE purchase_id IN (SELECT id FROM branch_purchases);
```

### branch_purchases

```sql
CREATE VIEW branch_purchases AS SELECT * FROM purchases WHERE branch_id=active_branch() OR active_branch()='*';
```

### branch_refunds

```sql
CREATE VIEW branch_refunds AS SELECT * FROM refunds WHERE order_id IN (SELECT id FROM branch_orders) OR return_id IN (SELECT id FROM branch_returns);
```

### branch_returns

```sql
CREATE VIEW branch_returns AS SELECT * FROM returns WHERE order_id IN (SELECT id FROM branch_orders);
```

### catalog_availability

```sql
CREATE VIEW catalog_availability AS SELECT variant_id,MAX(CASE WHEN offered AND available_today THEN CASE WHEN counted THEN on_hand-reserved ELSE 10000 END ELSE 0 END) AS available
 FROM inventory JOIN branches b ON b.id=branch_id JOIN variants v ON v.id=variant_id JOIN products p ON p.id=v.product_id WHERE b.active=1 AND offered=1 GROUP BY variant_id;
```
