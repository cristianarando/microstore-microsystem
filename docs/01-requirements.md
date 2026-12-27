# 01 — Requirements & RBAC Matrix

Microstore supports end-to-end retail operations for a Bolivian business with one or more branches in a **self-hosted single-tenant** deployment, covering a public online catalog with WhatsApp handoff, in-person POS, stock & purchase management, daily cash drawers, operating expenses, reporting, and encrypted backups.

## 1. Functional Requirements (FR)

| ID | Domain | Description |
| --- | --- | --- |
| **FR-01** | Public catalog | Publish products with multi-attribute variants (e.g., color, size, material), combined filtering by category, variant attributes, availability, and BOB price range, plus accent-insensitive full-text search. |
| **FR-02** | Shopping bag & quotes | Allow shoppers to build a local cart (`localStorage`), fetch authoritative server quotes (`/public/quote`), pick store pickup or an active delivery zone, and submit order requests without automated payment processing. |
| **FR-03** | Order tracking & WhatsApp | Issue an unguessable tracking link (`/pedido/:token`) backed by hashed tokens, displaying live order status, itemized breakdown, subtotal, delivery zone/fee, manual merchant QR when applicable, and direct WhatsApp contact URL. |
| **FR-04** | Online order workflow | Manage order state transitions (`PENDING_CONFIRMATION` -> `CONFIRMED` -> `READY` -> `OUT_FOR_DELIVERY` -> `FULFILLED` or `CANCELLED`), reserving inventory on acceptance, releasing reservations on cancellation, and streaming real-time order alerts over SSE (`GET /api/v1/admin/orders/events`). |
| **FR-05** | Point of Sale (POS) | Process walk-in sales from an active cash session with instant search by name/SKU/barcode, cash/QR/transfer payment, change calculation, authorized discounts, offline-tolerant IndexedDB checkout recovery, and printable non-fiscal receipts. |
| **FR-06** | Inventory & purchases | Track physical (`on_hand`) and `reserved` stock per branch and variant, create supplier purchase orders, receive partial or complete deliveries with weighted unit-cost updates, and cancel unreceived quantities cleanly. |
| **FR-07** | Cash & expenses | Open per-cashier cash sessions, record inflows/outflows across sales, cash expenses, refunds, and manual drawer adjustments, and enforce closing cash counts (requiring a reason of >= 3 characters whenever a discrepancy exists). |
| **FR-08** | Returns & refunds | Record item-level returns against fulfilled orders (with optional restocking for sellable units) and manually record monetary refunds with optional reference numbers and notes. |
| **FR-09** | Reporting & exports | Compute net period metrics (net sales, net collections, estimated gross margin, expenses, daily trend, top products, low stock) in `America/La_Paz` timezone, and export domain datasets in JSON and CSV formats. |
| **FR-10** | Security & backups | Manage staff roles, deactivation and zero-history deletion, TOTP MFA with recovery codes, owner-issued single-use password recovery links, immutable audit trails filterable by actor and date range, and AES-256-GCM encrypted backups with SQL integrity checks. |

## 2. Non-Functional Requirements (NFR)

| Category | ID | Verifiable Specification |
| --- | --- | --- |
| **Financial accuracy** | NFR-01 | All monetary values are stored and calculated in **integer cents (`INTEGER`)** of Bolivianos (BOB). Floating-point arithmetic is prohibited for totals, discounts, and cash balances. |
| **Transactional integrity** | NFR-02 | Mutations affecting inventory, reservations, drawer balances, payments, and order versions execute optimistic guards (`transaction_guards`) inside SQLite `BEGIN IMMEDIATE` transactions. |
| **Idempotency** | NFR-03 | Public order submissions and POS checkouts require an `Idempotency-Key` header paired with durable browser-side intent storage (IndexedDB) so retries replay original responses without duplicate charges or stock deductions. |
| **Audit immutability** | NFR-04 | SQLite database triggers enforce append-only behavior by rejecting any `UPDATE` or `DELETE` on `inventory_movements`, `cash_movements`, `audit_logs`, and `order_history`. |
| **Web & credential security** | NFR-05 | Opaque `HttpOnly` + `SameSite=Lax` session cookies, `scrypt` password hashing, credential generation counters (`auth_version`), strict origin checks (`PUBLIC_ORIGIN`), CSP on SSR/catalog pages, metadata-free PNG re-encoding, and persistent rate limiting. |
| **Accessibility & UI** | NFR-06 | Spanish end-user interface (`es-BO`), desktop/mobile responsiveness, keyboard navigation support, and automated WCAG compliance checks via `@axe-core/playwright`. |
| **Self-hosted portability** | NFR-07 | Runs as a standalone Node.js >= 24.10 process backed by local SQLite WAL and object storage (`DATA_DIR`), verifying SHA-256 checksums of SQL migrations at startup. |

## 3. Core Domain Rules

1. **Manual payment verification:** The platform performs no bank polling or payment-gateway settlement. Staff must explicitly confirm bank/QR payment verification before fulfilling an order or finalizing a POS sale.
2. **Reserved vs. available inventory:** `available = on_hand - reserved`. Unconfirmed online requests (`PENDING_CONFIRMATION`) do **not** decrement or reserve stock until accepted (`CONFIRMED`).
3. **Non-negative cash drawer:** Manual outflows and cash-settled expenses cannot reduce a session's expected drawer balance below zero (`INSUFFICIENT_DRAWER_CASH`).
4. **Safe metadata & master-record lifecycle:** Active categories in use require explicit detachment (`?detach=1`, setting products to uncategorized without deleting products), and deleting delivery zones sets `orders.delivery_zone_id = NULL` while preserving historical `delivery_zone_name` and `delivery_fee` snapshots. Employees and suppliers with existing activity or purchase orders cannot be hard-deleted (`409 USER_HAS_HISTORY`, `409 SUPPLIER_HAS_PURCHASES`) and are deactivated (`active = 0`) instead; customers with orders likewise reject deletion (`409 CUSTOMER_HAS_ORDERS`), while unused accounts/suppliers/customers without history can be deleted permanently.
5. **Bolivia-timezone immutable audit filtering:** Audit queries (`GET /api/v1/admin/audit`) filter by staff actor (`actor_id`), storefront customer (`actor_id=public`), scheduled task (`actor_id=system`), unattributed history (`actor_id=unknown`), and `America/La_Paz` (`-04:00`) date boundaries without mutating or pruning `audit_logs`.

## 4. Role-Based Access Control (RBAC) Matrix

Defined in [`src/shared/permissions.ts`](../src/shared/permissions.ts) and enforced on both API handlers (`authorize(user, permission)`) and client routes (`Guard` + `adminNavItems`):

| Permission | Code | `OWNER` | `ADMIN` | `INVENTORY` | `SELLER` | Covered Screens & Capabilities |
| --- | --- | :---: | :---: | :---: | :---: | --- |
| **Base access** | `all` | Yes | Yes | Yes | Yes | Admin product list (read), personal account (`Mi cuenta`: password, sessions, MFA) |
| **Sales & register** | `sales` | Yes | Yes | No | Yes | POS (`/pos`), Orders, Sales, Cash sessions, Customers (view, edit) |
| **Inventory & supply** | `inventory` | Yes | Yes | Yes | No | Inventory adjustments, Purchase orders, Suppliers (edit, status, delete unused), categories, counts and transfers |
| **Finance & ops** | `finance` | Yes | Yes | No | No | Product creation, editing and CSV import, executive dashboard, expenses, reports, Returns/Refunds, POS discounts, Customer delete (zero orders), Team/Settings read |
| **Owner exclusive** | `owner` | Yes | No | No | No | Store settings/images/zones edits, staff creation/editing/passwords/status/deletion, recovery links, Audit log, backups, historical cost reconciliation, JSON/CSV exports |

## Catalog interchange and operating profiles

Owners can export the editable catalog for the selected branch from Products. The Spanish template uses BOB for price and average cost and whole units for opening stock and minimum stock. The reporting export retains integer cents. The import wizard recognizes both formats and legacy option columns, and requests a unit for ambiguous headers. The browser accepts up to 20,000 rows in a 16 MiB file and validates the complete file in batches of up to 500 variant rows. The operator confirms each batch separately. Create mode can group variants. SKU update mode changes price and minimum only. Blank cells preserve existing values and a literal zero sets the value to zero. A repeated commit with the same idempotency key replays the original result.

The public catalog combines offers from active branches. A buyer chooses a pickup branch if there are multiple options. Delivery resolves the branch from the zone. The client carries the quoted branch into the order, including for single-branch pickup. Quotes and reservations validate a single branch. Confirmation requires an unexpired request, active variants, unarchived products and a payment option. Keep at least one payment method enabled to settle existing work. Hiding the catalog also pauses new quotes and orders, including open carts and old product links. The owner sees this effect before saving. A visible catalog can operate with checkout disabled. Existing requests, including unconfirmed ones, retain tracking and can still be processed. The POS has its own switch. Store owners can start from editable catalog, online, register or combined settings.
