# Microstore by Blueshift

Self-hosted single-store retail platform built for Bolivia: public storefront catalog, in-person point of sale (POS), and modular admin backoffice. The web interface uses Spanish (`es-BO`), monetary amounts are stored as integer BOB cents, business dates follow `America/La_Paz`, and WhatsApp handoff plus bank/QR payments rely on explicit manual staff verification.

## Quick start (local)

Requires **Node.js >= 24.10** and **pnpm >= 10**:

```sh
pnpm install --frozen-lockfile
pnpm setup:env
pnpm build
pnpm start
```

- **Admin panel & initial setup:** `http://127.0.0.1:3000/admin` (use `SETUP_TOKEN` from `.env`).
- **Public storefront:** `http://127.0.0.1:3000/`.
- **Live development server:** `pnpm dev`.

## Modular codebase layout

- `src/server/`: Hono REST API backed by SQLite (`node:sqlite` in WAL mode), organized into cross-cutting core (`core/`) and 13 vertical domain modules (`modules/`), mounted centrally in [`src/server/modules/index.ts`](src/server/modules/index.ts).
- `src/client/`: React 19 SPA organized into technical core (`core/`), shared UI primitives (`components/`), 17 domain feature folders (`features/`), and a single route registry in [`src/client/routes.tsx`](src/client/routes.tsx).
- `src/shared/`: Pure shared validators and domain logic (Unicode search folding, quote/pricing rules, Bolivian phone normalization, order lifecycle state machine, audit action dictionary).
- `src/runtime/` & `drizzle/`: Local SQLite/object-store runtime adapters and SHA-256 verified SQL migrations.

## Development & verification commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start Vite dev server and Hono API locally |
| `pnpm check` | Type-check all source and test files (`tsc --noEmit`) |
| `pnpm test` | Run Vitest unit and integration test suites |
| `pnpm build` | Build React client bundle and Node server (`dist/`) |
| `pnpm verify:artifact` | Smoke-test compiled server, SQLite, assets, and offline shell over HTTP |
| `pnpm test:e2e` | Build and run Playwright E2E + axe-core WCAG suites |
| `pnpm db:migrate` | Apply pending SQL migrations via compiled `dist/server/index.js` |
| `pnpm db:seed` | Populate an isolated demo store after building |
| `pnpm docs:reference` | Regenerate `docs/reference/routes.*` and `docs/reference/schema.*` |
| `pnpm docs:check` | Verify local links and required engineering handbook documents |
| `pnpm release:package` | Package standalone runtime ZIP into `outputs/microstore-self-hosted.zip` |

## Engineering documentation

See the full index and extensibility guide in [docs/README.md](docs/README.md):

1. [Requirements & RBAC matrix](docs/01-requirements.md)
2. [Use cases & sequence flows](docs/02-use-cases.md)
3. [C4 architecture & module layout](docs/03-c4-architecture.md)
4. [Data model & transactional invariants](docs/04-data-model.md)
5. [Security, encrypted backups & operations](docs/05-security-and-operations.md)
