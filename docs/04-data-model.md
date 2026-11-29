# 04 — Data Model & Transactional Invariants

Microstore persists state in **SQLite** configured with `WAL` journaling and `PRAGMA foreign_keys = ON`. The schema consists of **38 application tables** managed through 9 checked-in SQL migrations under [`drizzle/`](../drizzle/0000_initial.sql) (`0000` through `0008`). Complete column-by-column definitions and exact DDL triggers are generated into [docs/reference/schema.md](reference/schema.md).

## 1. Entity-Relationship Diagrams by Domain

### 1.1 Catalog, Inventory & Supply Chain

```mermaid
erDiagram
  categories ||--o{ products : "groups (ON DELETE SET NULL)"
  products ||--|{ variants : "contains"
  variants ||--|| inventory : "tracks balance"
  variants ||--o{ inventory_movements : "appends ledger"
  suppliers ||--o{ purchases : "supplies"
  purchases ||--|{ purchase_items : "contains lines"
  variants ||--o{ purchase_items : "references"
  purchases ||--o{ purchase_receipts : "records receipts"
  variants ||--o{ import_jobs : "tracks CSV import"

  categories {
    text id PK
    text name
  }
  products {
    text id PK
    text category_id FK
    text name
    integer published
    integer archived
  }
  variants {
    text id PK
    text product_id FK
    text sku UK
    text attributes
    integer price
    integer cost
    integer active
    integer version
  }
  inventory {
    text variant_id PK
    integer on_hand
    integer reserved
  }
  inventory_movements {
    text id PK
    text variant_id FK
    text kind
    integer quantity
    integer unit_cost
    text created_at
  }
  suppliers {
    text id PK
    text name
    text phone
    integer active
  }
```

### 1.2 Orders, Payments, Returns & Refunds

```mermaid
erDiagram
  customers ||--o{ orders : "places"
  delivery_zones ||--o{ orders : "snapshots fee (SET NULL)"
  orders ||--|{ order_items : "contains"
  orders ||--o{ order_history : "logs transitions"
  orders ||--o| payments : "receives payment"
  orders ||--o{ returns : "accepts returns"
  order_items ||--o{ returns : "specifies item"
  orders ||--o{ refunds : "cancellation refund"
  returns ||--o| refunds : "return refund"
  refunds ||--o| refund_details : "stores reference and note"

  orders {
    text id PK
    text code UK
    text channel
    text status
    text delivery_type
    integer delivery_fee
    text delivery_zone_name
    integer discount
    integer total
    integer version
  }
  payments {
    text id PK
    text order_id UK
    text method
    integer amount
    text reference
    text confirmed_at
  }
  refunds {
    text id PK
    text order_id FK
    text return_id UK
    text method
    integer amount
  }
```

### 1.3 Cash Drawer, Expenses & Private Attachments

```mermaid
erDiagram
  users ||--o{ cash_sessions : "opens shift"
  cash_sessions ||--o{ cash_movements : "appends cash ledger"
  users ||--o{ expenses : "records expense"
  expenses ||--o{ attachments : "attaches private receipt"

  cash_sessions {
    text id PK
    text user_id FK
    text register_name
    integer opening
    integer current_expected
    integer counted
    integer difference
    text closed_at
  }
  cash_movements {
    text id PK
    text session_id FK
    text type
    integer amount
    text reason
    text created_at
  }
  expenses {
    text id PK
    text description
    text category
    integer amount
    text method
    integer paid
    text incurred_on
  }
```

### 1.4 Identity, Security, Audit & Operations

```mermaid
erDiagram
  users ||--o{ sessions : "authenticates"
  sessions ||--o| session_details : "stores metadata"
  users ||--o| account_security : "stores MFA TOTP secret"
  users ||--o{ mfa_enrollments : "pending challenges"
  users ||--o{ recovery_codes : "digest-only codes"
  users ||--o{ password_resets : "one-use links"
  users ||--o{ audit_logs : "performs action"

  store_config {
    integer id PK
    text name
    text whatsapp
    integer version
  }
  idempotency {
    text scope PK
    text key PK
    text request_hash
    text response_json
  }
  transaction_guards {
    text id PK
    integer check_ok
  }
  backup_runs {
    text id PK
    text status
    integer byte_size
    text checksum
  }
```

---

## 2. Database Invariants & Integrity Guarantees

1. **Append-only ledger tables protected by SQLite triggers:**
   Migrations `0000_initial.sql` and `0002_production_controls.sql` attach `BEFORE UPDATE` and `BEFORE DELETE` triggers calling `RAISE(ABORT, ...)` on:
   - `inventory_movements`
   - `cash_movements`
   - `audit_logs`
   - `order_history`
   Application code cannot mutate or erase historical commercial or audit evidence.

2. **Optimistic guards inside atomic batches (`transaction_guards`):**
   Critical transactions evaluate preconditions (`available >= quantity`, expected `version`, or non-negative drawer balance) by inserting conditional expressions into `transaction_guards` with a `CHECK` constraint; a failing predicate immediately aborts and rolls back the entire transaction.

3. **Non-destructive deletion & lifecycle semantics:**
   - Deleting an in-use category returns `409 CATEGORY_IN_USE` unless called with `?detach=1`, which sets `products.category_id = NULL` rather than cascading onto products.
   - Deleting a delivery zone sets `orders.delivery_zone_id = NULL` while retaining immutable snapshots (`delivery_zone_name`, `delivery_fee`) on historical orders.
   - Products are archived (`products.archived = 1`) rather than hard-deleted so historical line items, returns, and inventory movements remain intact.
   - Employees (`users`), suppliers (`suppliers`), and customers (`customers`) allow permanent deletion strictly when zero historical audit/order/purchase references exist (`409 USER_HAS_HISTORY`, `409 SUPPLIER_HAS_PURCHASES`, `409 CUSTOMER_HAS_ORDERS`); otherwise staff and inactive suppliers (`active = 0`, enforced by `0008_lifecycle_controls.sql`) remain in read-only archival views to preserve historical attribution.

4. **Migration checksum verification at boot:**
   On startup (`src/runtime/store.ts`), Microstore validates SHA-256 hashes of every `drizzle/*.sql` file against applied migration records. Applied migrations must never be edited retroactively; schema changes always append a new migration file.
