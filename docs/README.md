# Engineering Documentation — Microstore by Blueshift

This directory contains the system's core engineering documentation. It is structured around architectural clarity, security auditing, data-integrity invariants, and long-term modular extensibility.

> [!NOTE]
> The end-user storefront, POS, and admin web interface are localized in **Spanish (`es-BO`)**, whereas all engineering documentation, code internals, schemas, and architecture references are authored in **English**.

For installation, onboarding, daily operations and recovery, use the [field guides](guides/README.md). They are included in the runtime ZIP.

## Documentation index

| Document | Focus | Mermaid Diagrams |
| --- | --- | --- |
| [01 — Requirements & RBAC Matrix](01-requirements.md) | Functional & non-functional requirements, domain rules, and permission table | — |
| [02 — Use Cases & Flows](02-use-cases.md) | Actors, capability map, order state machine, and critical transaction sequences | `flowchart LR`, `stateDiagram-v2`, `sequenceDiagram` |
| [03 — C4 Architecture & Modules](03-c4-architecture.md) | C1–C4 architecture views, vertical slices, and atomic idempotency design | `flowchart TD`, `sequenceDiagram` |
| [04 — Data Model & Invariants](04-data-model.md) | Domain ER diagrams, append-only SQLite triggers, optimistic locks, and migrations | `erDiagram` |
| [05 — Security & Operations](05-security-and-operations.md) | Auth, MFA, recovery links, AES-256-GCM backups, env vars, and operations | `flowchart LR`, `sequenceDiagram` |
| [06 — Retail API contract](06-retail-api.md) | Branch and shift scope, costs, checkout recovery, export formats and upgrade sequence | — |
| [Generated HTTP Route Inventory](reference/routes.md) | Auto-generated inventory of HTTP handlers linked to exact source lines | — |
| [Generated Schema Dictionary](reference/schema.md) | Columns, foreign keys, indexes, and triggers across the application tables | — |

---

## Modularity & Extensibility Guide

The codebase is organized as **vertical domain slices** on both backend and frontend, sharing minimal infrastructure cores:

```mermaid
flowchart LR
  subgraph Client["src/client/ (Frontend SPA)"]
    CCore["core/ (api, format, context, hooks)"]
    CComp["components/ (Button, DataTable, Form, Modal)"]
    CRoutes["routes.tsx + shell/navigation.ts"]
    CFeat["features/<domain>/"]
    CFeat --> CCore
    CFeat --> CComp
    CRoutes --> CFeat
  end
  subgraph Shared["src/shared/"]
    SPure["Pure domain rules (permissions, catalog, order-lifecycle, audit-labels, phone)"]
  end
  subgraph Server["src/server/ (Hono REST API)"]
    SCore["core/ (contracts, db, crypto, idempotency, pagination, middleware)"]
    SMod["modules/<domain>/"]
    SReg["modules/index.ts (registerModules)"]
    SMod --> SCore
    SReg --> SMod
  end
  CFeat --> SPure
  SMod --> SPure
```

### Adding a backend domain module

1. Create `src/server/modules/<domain>/` with focused route files (e.g., `routes.ts`) and a barrel `index.ts` exporting your `Hono<AppEnv>` router(s).
2. Rely only on [`src/server/core/`](../src/server/core/db.ts) primitives: `authorize(user, permission)`, `atomic()`, `one()`, `rows()`, `sql()`, `pageRows()`, `Problem`, and `key()` for idempotency.
3. Register the router inside `registerModules(app)` in [`src/server/modules/index.ts`](../src/server/modules/index.ts) via `app.route("<prefix>", <routerVar>)`.
4. If the module records audit logs, add a readable label in [`src/shared/audit-labels.ts`](../src/shared/audit-labels.ts).
5. Run `pnpm docs:reference` and `pnpm check` to regenerate `docs/reference/routes.md` and validate types.

### Adding or removing a frontend feature slice

1. Create `src/client/features/<domain>/` containing cohesive screen/panel components and export its public surface through `index.ts`.
2. Consume only [`src/client/core/`](../src/client/core/api.ts) (`api`, `command`, `money`, `date`, `useData`, `useApp`) and [`src/client/components/`](../src/client/components/index.ts). Avoid cross-importing internal helpers between sibling features; put shared UI primitives in `components/`. Both sales channels use the cart and retained checkout logic in `features/checkout/`.
3. Mount the route in [`src/client/routes.tsx`](../src/client/routes.tsx) and add its navigation/breadcrumb entry in [`src/client/features/shell/navigation.ts`](../src/client/features/shell/navigation.ts).
4. To **disable or remove** a capability cleanly, remove its `<Route>` and navigation entry (plus its `app.route(...)` mount in `src/server/modules/index.ts`) without impacting unrelated modules.
