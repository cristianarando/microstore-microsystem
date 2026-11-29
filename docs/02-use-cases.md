# 02 — Use Cases & Critical Flows

## 1. Actor & Use-Case Overview

```mermaid
flowchart LR
  Customer["Online Shopper"]
  Seller["Seller / Cashier (SELLER)"]
  InvClerk["Inventory Clerk (INVENTORY)"]
  Admin["Manager (ADMIN)"]
  Owner["Store Owner (OWNER)"]

  subgraph Storefront["Public Storefront"]
    UC1["Browse catalog and filter variants"]
    UC2["Manage bag and request server quote"]
    UC3["Submit online order request"]
    UC4["Track order status and open WhatsApp"]
  end

  subgraph Operations["Sales & Fulfillment"]
    UC5["Open and close cash drawer session"]
    UC6["Complete walk-in POS sale"]
    UC7["Accept, confirm payment, and fulfill orders"]
    UC8["Process line returns and manual refunds"]
  end

  subgraph SupplyFinance["Supply & Finance"]
    UC9["Manage products, variants, SKUs, categories"]
    UC10["Create and receive supplier purchases"]
    UC11["Adjust stock and record expenses"]
    UC12["Inspect reports and gross margin"]
  end

  subgraph Governance["Governance & Security"]
    UC13["Configure store settings, zones, staff"]
    UC14["Inspect immutable audit trail"]
    UC15["Create encrypted backups and export data"]
    UC16["Manage personal MFA and recovery links"]
  end

  Customer --> UC1
  Customer --> UC2
  Customer --> UC3
  Customer --> UC4

  Seller --> UC5
  Seller --> UC6
  Seller --> UC7
  Admin --> UC5
  Admin --> UC6
  Admin --> UC7
  Admin --> UC8
  Owner --> UC5
  Owner --> UC6
  Owner --> UC7
  Owner --> UC8

  InvClerk --> UC9
  InvClerk --> UC10
  InvClerk --> UC11
  Admin --> UC9
  Admin --> UC10
  Admin --> UC11
  Admin --> UC12
  Owner --> UC9
  Owner --> UC10
  Owner --> UC11
  Owner --> UC12

  Owner --> UC13
  Owner --> UC14
  Owner --> UC15
  Seller --> UC16
  InvClerk --> UC16
  Admin --> UC16
  Owner --> UC16
```

---

## 2. Order Lifecycle State Machine

Valid state transitions are shared between server and client in [`src/shared/order-lifecycle.ts`](../src/shared/order-lifecycle.ts):

```mermaid
stateDiagram-v2
  [*] --> PENDING_CONFIRMATION: Online request (unreserved)
  PENDING_CONFIRMATION --> CONFIRMED: Accept and reserve inventory
  PENDING_CONFIRMATION --> CANCELLED: Cancel or auto-expire (no stock change)

  CONFIRMED --> READY: Order packed and ready
  CONFIRMED --> CANCELLED: Cancel (release reserved stock)

  READY --> FULFILLED: Complete PICKUP (requires verified payment)
  READY --> OUT_FOR_DELIVERY: Dispatch DELIVERY order
  READY --> CANCELLED: Cancel (release reserved stock)

  OUT_FOR_DELIVERY --> FULFILLED: Confirm customer delivery (requires payment)
  OUT_FOR_DELIVERY --> CANCELLED: Cancel (requires physical return check)

  [*] --> FULFILLED: Direct POS sale (deducts stock and settles immediately)
  FULFILLED --> [*]: Eligible for item returns and refunds
  CANCELLED --> [*]: Requires manual refund if payment existed
```

---

## 3. Sequence: Online Order, Fulfillment & Tracking

```mermaid
sequenceDiagram
  autonumber
  actor C as Shopper
  participant UI as Storefront SPA (IndexedDB)
  participant API as Public Orders API
  participant DB as SQLite WAL
  actor S as Store Staff

  C->>UI: Picks variants and submits order request
  UI->>API: POST /api/v1/public/quote
  API->>DB: Verify store open, stock availability, zone fee
  API-->>UI: Authoritative quote (subtotal, delivery_fee, total)
  UI->>API: POST /api/v1/public/orders + Idempotency-Key
  API->>DB: BEGIN IMMEDIATE -> Insert order PENDING_CONFIRMATION + audit_log
  API-->>UI: 201 { code, tracking_url, whatsapp_url }
  UI-->>C: Shows WhatsApp CTA and clears ordered items

  C->>S: Coordinates payment and pickup/delivery on WhatsApp
  S->>API: POST /api/v1/admin/orders/:id/transition (CONFIRMED, version)
  API->>DB: Guard checks available >= qty -> Increments reserved
  S->>API: POST /api/v1/admin/orders/:id/payments (verified=true)
  API->>DB: Inserts payment (+ cash_movement if CASH)
  S->>API: POST /api/v1/admin/orders/:id/transition (FULFILLED)
  API->>DB: Decrements on_hand & reserved + Appends inventory_movements (SALE)

  C->>UI: Visits /pedido/:token
  UI->>API: GET /api/v1/public/track/:token
  API-->>UI: Live status, line items, subtotal, delivery info, payment, WhatsApp link
```

---

## 4. Sequence: POS Sale with Crash/Network Recovery

```mermaid
sequenceDiagram
  autonumber
  actor K as Cashier
  participant POS as PosPage (IndexedDB Queue)
  participant API as POS Module API
  participant DB as SQLite WAL

  K->>POS: Builds basket and clicks Cobrar
  POS->>API: POST /api/v1/pos/review (variant IDs)
  API-->>POS: Live prices, stock levels, active payment flags
  K->>POS: Chooses payment method / cash tendered and confirms
  POS->>POS: Persists payload + UUID in IndexedDB (strict durability)
  POS->>API: POST /api/v1/pos/checkout + Idempotency-Key(UUID)
  Note over POS,API: On network timeout or tab crash, UUID remains queued in IndexedDB
  API->>DB: atomic() -> Check key -> Persist FULFILLED order, movements, payment, cash, response_json
  API-->>POS: 201 Sale receipt payload
  POS->>POS: Clears IndexedDB intent and opens receipt modal
  K->>POS: Retries "Verificar cobro" after reconnect
  POS->>API: POST /api/v1/pos/checkout with original Idempotency-Key
  API->>DB: replay() returns cached response_json without double-charging
```

---

## 5. Sequence: Purchasing, Cash Sessions, Expenses & Returns

```mermaid
sequenceDiagram
  autonumber
  actor M as Staff (Inventory / Admin)
  participant OPS as Purchases / Cash / Returns API
  participant DB as SQLite WAL

  M->>OPS: POST /api/v1/admin/purchases (lines + unit costs)
  OPS->>DB: Creates purchase in ORDERED status
  M->>OPS: POST /api/v1/admin/purchases/:id/receive
  OPS->>DB: Updates received_qty, adds inventory.on_hand, recalculates cost, writes PURCHASE movement

  M->>OPS: POST /api/v1/admin/cash/sessions (opening float)
  OPS->>DB: Opens single active drawer session for staff user
  M->>OPS: POST /api/v1/admin/expenses (CASH, paid=true)
  OPS->>DB: Guard verifies balance >= amount -> Inserts expense + negative cash_movement
  M->>OPS: POST /api/v1/admin/cash/sessions/:id/close (counted, reason)
  OPS->>DB: Enforces reason >= 3 chars if difference != 0 -> Locks session

  M->>OPS: POST /api/v1/admin/orders/:id/returns + /refund
  OPS->>DB: Records return (+ inventory restock if sellable) and refund (+ cash_movement if CASH)
```
