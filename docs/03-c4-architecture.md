# 03 — C4 Architecture & Modular Layout

Microstore is built as a **modular vertical-slice monolith** running inside a single Node.js process paired with local SQLite (`node:sqlite`), keeping deployment simple on commodity hardware while preserving strict domain boundaries in code.

## Level 1 — System Context (C1)

```mermaid
flowchart TD
  Shopper["Online Shopper (Bolivia)"]
  Staff["Store Staff (Owner / Admin / Inventory / Seller)"]
  Microstore["Microstore by Blueshift (Web SPA + REST API + SQLite)"]
  WhatsApp["WhatsApp Web / Mobile (Manual Coordination)"]
  Banking["Bolivian Banking / QR Apps (Human Verification)"]
  Operator["System Operator (Reverse Proxy TLS + External Backups)"]

  Shopper -->|"Browses catalog, gets quote, places request"| Microstore
  Shopper <-->|"Coordinates payment & delivery directly"| WhatsApp
  Staff -->|"Runs POS, orders, purchasing, drawer, settings"| Microstore
  Staff -->|"Verifies bank transfers / QR receipts manually"| Banking
  Staff -->|"Confirms details with shopper"| WhatsApp
  Operator -->|"Terminates HTTPS, manages .env & offline copies"| Microstore
```

---

## Level 2 — Containers (C2)

```mermaid
flowchart TB
  subgraph Browser["Client Browser (Desktop / Mobile / PWA)"]
    SPA["React 19 SPA + Service Worker + IndexedDB Recovery Queue"]
  end

  subgraph Host["Node.js >= 24.10 Process (dist/server/index.js)"]
    Server["Hono HTTP Server + Core Middleware (Origin, Session, Security Headers, Errors)"]
    Tasks["Background Maintenance (Expire stale requests & prune old backups)"]
  end

  subgraph Storage["Local Storage (DATA_DIR)"]
    SQLite["SQLite WAL Database (store.sqlite via node:sqlite)"]
    Objects["Local Object Store (data/objects/: sanitized PNGs & .enc backups)"]
  end

  SPA -->|"HTTPS JSON + HttpOnly Cookies (/api/v1/*)"| Server
  SPA -->|"SSR Catalog Meta / Product SEO Pages (/producto/:slug)"| Server
  Server -->|"BEGIN IMMEDIATE Transactions + Parameterized SQL"| SQLite
  Server -->|"Read / write sanitized PNGs and backup blobs"| Objects
  Tasks -->|"Scheduled cleanup and pruning"| SQLite
```

---

## Level 3 — Component & Module Architecture (C3)

### 3.1 Backend (`src/server/`)

[`src/server/core/`](../src/server/core/db.ts) provides purely cross-cutting infrastructure (`contracts`, `db`, `crypto`, `idempotency`, `pagination`, `middleware`). Business endpoints live inside **13 self-contained domain slices** mounted explicitly in [`src/server/modules/index.ts`](../src/server/modules/index.ts):

```mermaid
flowchart TD
  Entry["src/server/index.ts (App root + SPA fallback + scheduler)"]
  MW["core/middleware.ts (Origin check, Cookie auth, CSP/Headers, Problem handler)"]
  Reg["modules/index.ts (registerModules)"]

  subgraph Modules["src/server/modules/ (13 Domain Vertical Slices)"]
    MAuth["auth (login, setup, TOTP MFA, recovery links, account)"]
    MCat["catalog (categories, products, variants, CSV import)"]
    MMed["media (bounded PNG decoder/encoder, images, private attachments)"]
    MInv["inventory (stock levels, adjustments, suppliers, purchases)"]
    MOrd["orders (server pricing, settlement, online requests, admin orders, returns)"]
    MPos["pos (pre-sale review & idempotent walk-in checkout)"]
    MCash["cash (register sessions, cash movements, expenses)"]
    MCust["customers (customer directory and order history)"]
    MStore["store (merchant config, payment flags, delivery zones)"]
    MTeam["team (staff accounts, role/status governance, recovery links)"]
    MRep["reporting (searchable audit log, period reports, JSON/CSV exports)"]
    MOps["operations (SQL integrity checks, AES-GCM backups, maintenance)"]
    MSF["storefront (public catalog API, variant filters, sitemap/robots/SSR SEO)"]
    MEvt["core/events.ts (per-database SSE pub/sub for GET /admin/orders/events)"]
  end

  Core["src/server/core/ + src/runtime/ + src/shared/"]

  Entry --> MW
  Entry --> Reg
  Reg --> Modules
  Modules --> Core
```

Order queries, transitions, payments, returns and refunds each have a route module. Inventory separates product counting rules, physical counts and transfers. The backup routes share download handlers with the operations client, while snapshot compatibility and restore steps live in the operations domain. The browser and server use the same cumulative rounding rule for partial returns in [shared/returns.ts](../src/shared/returns.ts).

### 3.2 Frontend (`src/client/`)

The React client separates infrastructure (`core/`) and shared UI primitives (`components/`) from domain features under `src/client/features/`, connected via [`src/client/routes.tsx`](../src/client/routes.tsx):

```mermaid
flowchart TD
  Root["main.tsx -> app.tsx (AppContext, online listener, gated /auth/me on /admin & /pos)"]
  Routes["routes.tsx (Central declarative route table)"]
  Shell["features/shell (AdminShell + store logo switcher, live SSE order listener, Guard)"]
  SF["features/storefront (Home, Catalog, Product, Cart, Checkout, Tracking)"]

  subgraph Features["Admin & POS Features"]
    F1["auth · team · configuration · audit · backups"]
    F2["dashboard · catalog · inventory · purchases"]
    F3["orders · pos · cash · expenses · customers · reports"]
  end

  UI["components/ + core/ (api, format, context, hooks, images)"]

  Root --> Routes
  Routes --> Shell
  Routes --> SF
  Shell --> Features
  Checkout["features/checkout (cart, quantity controls, saved baskets, retry state)"]
  SF --> Checkout
  F3 --> Checkout
  SF --> UI
  Features --> UI
```

---

## Level 4 — Atomic Execution & Idempotency Code Design (C4)

All state-mutating financial and inventory endpoints execute through `atomic()` in [`src/server/core/db.ts`](../src/server/core/db.ts):

```mermaid
sequenceDiagram
  autonumber
  participant Handler as Domain Route (e.g., pos / orders / cash)
  participant DBCore as core/db.ts (atomic)
  participant SQLite as SQLite (BEGIN IMMEDIATE)

  Handler->>DBCore: Builds SQL statements + optimistic transaction_guards
  Handler->>DBCore: Supplies idempotency { scope, key, requestHash } + audit payload
  DBCore->>SQLite: BEGIN IMMEDIATE TRANSACTION
  DBCore->>SQLite: Lookup Idempotency-Key + scope + request_hash
  alt Matching retry already completed
    SQLite-->>Handler: Replay cached response_json (no side effects)
  else First execution
    DBCore->>SQLite: Execute all statements + insert transaction_guards CHECK(ok=1)
    Note over DBCore,SQLite: Any failed guard (insufficient stock, negative drawer, stale version) aborts and rolls back atomically
    DBCore->>SQLite: Insert audit_logs + idempotency record inside same transaction
    DBCore->>SQLite: COMMIT
    SQLite-->>Handler: Committed consistent result
  end
```
