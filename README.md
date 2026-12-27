# Microstore by Blueshift

[![Verify](https://github.com/cristianarando/microstore-microsystem/actions/workflows/ci.yml/badge.svg)](https://github.com/cristianarando/microstore-microsystem/actions/workflows/ci.yml)
![Node.js >= 24.10](https://img.shields.io/badge/Node.js-%3E%3D24.10-171717)
![SQLite WAL](https://img.shields.io/badge/Storage-SQLite%20WAL-171717)
![pnpm 12](https://img.shields.io/badge/pnpm-12-171717)

Self-hosted, single-business retail platform with one or more branches built for Bolivia (`BOB` / `America/La_Paz`): public storefront catalog with WhatsApp handoff, live Server-Sent Events (SSE) order notifications, in-person Point of Sale (POS), inventory and purchasing with weighted average cost, cash drawer accounting, and AES-256-GCM encrypted backups — all running inside a single Node.js process backed by SQLite WAL.

> **Localization design:** The customer storefront, POS, and admin backoffice are localized in **Bolivian Spanish (`es-BO`)**, whereas source code, schemas, tests, and engineering documentation are authored in **English**.

---

Version 1.1 adds branch-specific stock and order fulfillment, editable sales channels, optional product counting, CSV catalog exchange, mixed tenders, held tickets, physical counts and stock transfers. Existing installations migrate to **Principal**. The owner manages branches and sales channels under *Configuración*, assigns employee access under *Equipo*, and selects the operating branch in the administration header. [Upgrade and recovery](docs/guides/maintenance-and-recovery.md)

## Install and operate a store

Start with the [field guides](docs/guides/README.md) for installation from the release ZIP, business onboarding, day-to-day operations and recovery. They also ship inside the distribution.

## Product Tour

| Public Catalog & Filters | Checkout & Live BOB Quote |
| --- | --- |
| ![Public Storefront Catalog](docs/screenshots/01-storefront-catalog.png) | ![Shopping Bag and Checkout ChoiceCards](docs/screenshots/02-checkout-and-bag.png) |
| Searchable multi-attribute catalog (`Ropa`, `Accesorios`, `Tecnología`, `Hogar`), stock indicators, and combined price/attribute filters. | Tactile fulfillment selectors (`Retiro en tienda` / `Delivery local`), zone-based delivery pricing, server quote verification, and WhatsApp order handoff. |

| Executive Dashboard | Real-Time Orders (SSE) |
| --- | --- |
| ![Admin Executive Dashboard](docs/screenshots/03-admin-dashboard.png) | ![Orders and Real-Time SSE Alert](docs/screenshots/04-orders-and-live-sse.png) |
| Daily net sales, confirmed collections across cash and bank/QR, pending requests, low-stock alerts, and active cash session balance. | Live `EventSource` order alerts (`Nuevo pedido online`) with automatic table synchronization, status tabs, reservations, and manual payment/refund modals. |

| In-Person Point of Sale (POS) | Staff & Lifecycle Governance |
| --- | --- |
| ![Point of Sale](docs/screenshots/05-point-of-sale.png) | ![Team Governance and Status Pills](docs/screenshots/06-team-and-audit.png) |
| Barcode/SKU search, open register balance, authorized discounts, offline-tolerant IndexedDB checkout recovery, and thermal receipt printing. | Active/deactivated staff views, status pills, owner-issued recovery links, compact icon actions, and zero-history deletion guards preserving immutable audit logs. |

---

## Core Capabilities

- **Public Storefront & WhatsApp Handoff:** Responsive desktop and mobile storefront with SSR SEO product pages, accent-insensitive search folding, variant attribute filters, shopping bag persistence, unguessable tracking tokens (`/pedido/:token`), and manual merchant QR display.
- **Real-Time Order Stream (SSE):** Authenticated `GET /api/v1/admin/orders/events` (`text/event-stream`) pushes new online customer requests (`order.created`) and status/payment transitions (`order.updated`) instantly across open admin and POS tabs with automatic reconnect synchronization and zero external dependencies.
- **Tactile UI & Dense Operations Tables:** Visible radio `ChoiceCards` replace nested dropdowns across payments, refunds, cash movements, expenses, staff roles, brand colors, and checkout fulfillment, paired with compact icon row actions (`IconActionButton`) and status pills.
- **Inventory & Purchasing Ledger:** Distinguishes `on_hand` vs. `reserved` stock; updates stock only when receiving purchase orders (`PURCHASE_IN`), recalculating integer weighted average unit cost (`avg_cost`) and allowing cancellation of unreceived remainders.
- **Cash Sessions & Financial Controls:** Enforces per-cashier cash drawer sessions, non-negative drawer cash outflow guards (`INSUFFICIENT_DRAWER_CASH`), item-level returns with optional restocking, manual refund records, and daily period reporting in `America/La_Paz` (`GMT-4`).
- **Governance & Audit Integrity:** Append-only SQLite database triggers block `UPDATE`/`DELETE` on `audit_logs`, `inventory_movements`, `cash_movements`, and `order_history`. Audit logs filter by staff actor, online customer (`public`), and Bolivia-timezone date ranges. Employees, suppliers, and customers allow permanent deletion only when zero historical references exist; otherwise accounts and suppliers deactivate cleanly without breaking historical records.
- **Security & Encrypted Operations:** `scrypt` password hashes, opaque `HttpOnly` + `SameSite=Lax` sessions, credential generation counters (`auth_version`), TOTP 2FA with one-time recovery codes, owner-assisted password recovery links, bounded pure-JS PNG sanitization, AES-256-GCM encrypted store backups, and isolated pre-migration snapshot restore verification.

---

## Architecture Highlights

- **Single-Process Modular Monolith:** Zero external cache, message broker, or database services required. Backed by Node.js `>= 24.10` (`node:sqlite` in WAL mode + local object storage in `DATA_DIR`) and bundled via Vite + esbuild.
- **Strict Vertical Slices:**
  - `src/server/`: Cross-cutting core (`core/`) + **13 vertical domain modules** (`modules/`) exposing **138 concrete HTTP handlers**, mounted centrally in [`src/server/modules/index.ts`](src/server/modules/index.ts).
  - `src/client/`: Shared core (`core/`) + UI primitives (`components/`) + feature slices (`features/`) routed through [`src/client/routes.tsx`](src/client/routes.tsx).
  - `src/shared/`: Pure domain validators shared by browser and server (BOB integer cent calculations, search folding, Bolivian `+591` phone normalization, order state transitions, permissions, and audit labels).
  - `src/runtime/` & `drizzle/`: Local SQLite/object-store adapters, SSE shutdown cleanup, and **checksum-verified SQL migrations** (see the [schema reference](docs/reference/schema.md)).
- **Integer Cents & Optimistic Concurrency:** Monetary math avoids floating point completely; critical mutations run inside `BEGIN IMMEDIATE` transactions with `transaction_guards` checks and `Idempotency-Key` replay protection.

---

## Role-Based Access Control (RBAC)

| Role | Label (`es-BO`) | Default Home | Access Scope |
| --- | --- | --- | --- |
| `OWNER` | Propietario | `/admin` | Full workspace, store configuration & media, delivery zones, staff lifecycle/passwords/recovery links, audit log, backups, JSON/CSV exports |
| `ADMIN` | Administrador | `/admin` | Executive dashboard, orders, POS, discounts, cash sessions, expenses, returns/refunds, customers, products, inventory, reports |
| `INVENTORY` | Inventario | `/admin/inventario` | Read-only product list, stock adjustments, suppliers, purchase orders & receipts, personal security (`Mi cuenta`) |
| `SELLER` | Vendedor / cajero | `/pos` | In-person POS, online order lifecycle transitions, manual payment confirmation, own cash session, customers, personal security (`Mi cuenta`) |

---

## Quick Start (Local Production Build)

Requires **Node.js >= 24.10** and **pnpm >= 10**:

```sh
pnpm install --frozen-lockfile
pnpm setup:env
pnpm build
pnpm start
```

- **Admin backoffice & first-run wizard:** `http://127.0.0.1:3000/admin` (enter `SETUP_TOKEN` from `.env`).
- **Public storefront:** `http://127.0.0.1:3000/`.
- **Live development server (Vite + API):** `pnpm dev`.

### Try with the Isolated Demo Store

Seed a pre-populated Bolivian demo store (`Casa Norte`, studio product photos, sample variants, delivery zones, and an owner account) into `./demo-data`:

```sh
pnpm build
pnpm db:seed
```

The command prints a one-time generated password for `demo@microstore.local`. Launch the demo without touching `./data`:

```powershell
# Windows PowerShell
$env:DATA_DIR="./demo-data"; pnpm start
```

```sh
# macOS / Linux
DATA_DIR=./demo-data pnpm start
```

### Multi-Store Self-Hosting

Each independent business uses its own configuration, data directory, origin, port, installation ID and generated keys. Locations belonging to the same merchant share one installation and use its branch settings. Follow the [installation guide](docs/guides/installation.md) and [new business implementation guide](docs/guides/new-business.md).

---

## Development & Verification Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start Vite dev server and Hono API locally |
| `pnpm check` | Type-check all source and test files (`tsc --noEmit`) |
| `pnpm test` | Run the Vitest unit and integration suites |
| `pnpm build` | Build React client bundle, service worker cache manifest, and Node server (`dist/`) |
| `pnpm verify:artifact` | Smoke-test compiled server, SQLite migrations, assets, and offline shell over HTTP |
| `python3 -m unittest discover -s tests -p 'test*.py'` | Verify the hosted transport safeguards |
| `pnpm audit` | Check runtime and development dependencies against the current advisory database |
| `pnpm test:e2e` | Build and run the Playwright browser journeys and `@axe-core/playwright` accessibility checks |
| `pnpm db:migrate` | Apply pending SQL migrations via compiled `dist/server/index.js` |
| `pnpm db:seed` | Populate isolated `./demo-data` sample store |
| `pnpm docs:reference` | Regenerate `docs/reference/routes.*` and `docs/reference/schema.*` |
| `pnpm docs:check` | Verify local Markdown links, image targets, and handbook completeness |
| `pnpm release:package` | Package standalone runtime ZIP into `outputs/microstore-self-hosted.zip` |

---

## Engineering Documentation

Comprehensive architecture handbooks and auto-generated references live under [`docs/`](docs/README.md):

1. [Requirements, Domain Rules & RBAC Matrix](docs/01-requirements.md)
2. [Use Cases, Order State Machine & Sequence Flows](docs/02-use-cases.md)
3. [C4 Architecture & Modular Vertical Slices](docs/03-c4-architecture.md)
4. [Data Model, ER Diagrams & SQLite Invariants](docs/04-data-model.md)
5. [Security, Encrypted Backups & Operations](docs/05-security-and-operations.md)
6. [Retail API contract and upgrade notes](docs/06-retail-api.md)
7. [Generated HTTP Route Inventory (138 Handlers)](docs/reference/routes.md) & [Schema Dictionary (45 Tables, 13 Migrations)](docs/reference/schema.md)
