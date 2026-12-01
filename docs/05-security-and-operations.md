# 05 — Security & Self-Hosted Operations

## 1. Request Security & Authentication Pipeline

```mermaid
flowchart LR
  Req["Incoming HTTP Request"] --> Origin{"Valid Origin / Host (PUBLIC_ORIGIN)?"}
  Origin -->|"Invalid on mutation"| Block1["403 ORIGIN_MISMATCH"]
  Origin -->|"Allowed"| RL{"Within rate_limits?"}
  RL -->|"Exceeded"| Block2["429 RATE_LIMITED"]
  RL -->|"Allowed"| Auth["Cookie Session Auth -> Validates sessions + users.active + auth_version"]
  Auth --> Role{"authorize(user, permission)"}
  Role -->|"Denied"| Block3["403 FORBIDDEN"]
  Role -->|"Granted"| Handler["Domain Handler + Idempotency + Audit"]
```

### Implemented security controls

- **Password hashing:** `@noble/hashes` `scrypt` (`passwordHash` + constant-time verification). Accounts enforce a **12-character minimum** password length.
- **Revocable opaque sessions & credential versioning:** Cookie tokens are stored by SHA-256 hash in `sessions`. Users can revoke all other active sessions from `/admin/cuenta`. Changing a password or toggling account status increments `users.auth_version`, immediately invalidating prior sessions, pending recovery links, and unconfirmed MFA enrollments.
- **TOTP MFA & recovery codes:** RFC 6238 authenticator enrollment with single-use backup recovery codes stored solely as cryptographic digests (`recovery_codes`), protected by login and MFA rate limits.
- **Owner-assisted one-use recovery links:** The `OWNER` can issue single-use reset links from `/admin/equipo` for staff members to reset credentials at `/recuperar`.
- **Login lockout DoS mitigation:** Rate-limit keys combine IP and identity (`CLIENT_IP`) so repeated failed guesses from one IP do not lock out legitimate staff authenticating from another network.
- **Image sanitization (`media`):** Uploaded images (product photos, logos, merchant QR, private expense receipts) undergo size/type checks and bounded server-side re-encoding (`src/server/modules/media/png.ts`) to strip metadata and malformed chunks. Expense attachments require `ADMIN` or `OWNER` authentication and are never exposed publicly.
- **Origin & header hardening:** Mutation origin validation against `PUBLIC_ORIGIN`, `SameSite=Lax`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, and Content Security Policy (CSP) headers on HTML/SSR responses.

---

## 2. Encrypted Backups, Integrity Checks & Restore Flow

```mermaid
sequenceDiagram
  autonumber
  actor O as Store Owner (OWNER)
  participant Ops as Operations Module
  participant Crypto as AES-256-GCM (BACKUP_SECRET)
  participant Disk as Storage & Transfer Tool

  O->>Ops: POST /api/v1/admin/backups
  Ops->>Ops: Creates consistent isolated SQLite snapshot + SHA-256
  Ops->>Crypto: Encrypts records, large table parts and private receipt images via AES-256-GCM
  Crypto-->>Disk: Persists backup_runs row and encrypted blob
  O->>Ops: Downloads encrypted database (.enc) and file manifest JSON
  Note over O,Disk: Restoration via scripts/store-transfer.py targets a clean isolated database and places the store into maintenance_mode=1 on startup until verified.
```

Use the current `scripts/store-transfer.py` for a complete portable copy. It downloads the encrypted snapshot, any encrypted table parts, private receipts and public artwork, then checks their digests. The restore client accepts both the original single-file database format and the new multipart format. Historic v1 copies can contain readable receipt images. Create a new backup and protect older copies according to the store's retention policy.

---

## 3. Environment Variables (`.env`)

Generated securely with `pnpm setup:env` ([`scripts/setup-env.mjs`](../scripts/setup-env.mjs)):

| Variable | Required | Purpose |
| --- | --- | --- |
| `HOST` | Yes | Bind interface for Node server (default `127.0.0.1`) |
| `PORT` | Yes | Local listening port (default `3000`) |
| `DATA_DIR` | Yes | Persistent directory holding `store.sqlite` and `objects/` |
| `PUBLIC_ORIGIN` | Production | Exact public HTTPS origin (e.g., `https://store.example.com`) |
| `INSTALLATION_ID` | Yes | Unique installation UUID |
| `SETUP_TOKEN` | First setup | Installation token required to create the initial `OWNER` at `/admin` |
| `AUTH_SECRET` | Yes | Cryptographic secret for session handling |
| `TRACKING_SECRET` | Yes | HMAC secret for public order tracking tokens (`/pedido/:token`) |
| `BACKUP_SECRET` | Backups | 256-bit secret for AES-256-GCM backup encryption |
| `OPERATIONS_SECRET` | Restore | Operational secret guarding isolated database restoration |

On POSIX hosts, run the service with its own account. A pre-created `DATA_DIR` must be owned by that account and have mode `0700`. The runtime checks the directory and restricts SQLite files before opening them. On Windows, grant the service account and authorized administrators access through the directory's ACL.

---

## 4. Deployment, Daily Maintenance & Verification

1. **Production bootstrap:**
   ```sh
   pnpm install --frozen-lockfile
   pnpm setup:env
   pnpm build
   pnpm start
   ```
   Configure `PUBLIC_ORIGIN` in `.env` and run Microstore behind a TLS-terminating reverse proxy (Caddy, Nginx, or Cloudflare Tunnel). Never expose unencrypted HTTP directly to the public Internet.

2. **Scheduled maintenance tasks:**
   [`src/server/modules/operations/maintenance.ts`](../src/server/modules/operations/maintenance.ts) periodically expires unconfirmed online requests older than `store_config.pending_expiry_hours`, cleans expired rate-limit/idempotency rows, and prunes old backup runs according to retention limits.

3. **Integrity verification, real-time notifications & route catalog:**
   - `/admin/respaldos` executes `GET /api/v1/admin/integrity`, running SQLite `foreign_key_check` plus ledger reconciliation comparing `inventory.on_hand` vs. `inventory_movements`, `inventory.reserved` vs. active orders, and `cash_sessions` vs. `cash_movements`.
   - `GET /api/v1/admin/orders/events` streams authenticated `sales`-scoped order notifications over Server-Sent Events (`text/event-stream`) with 25 s heartbeats and graceful socket teardown during server shutdown or backup restore.
   - Browse the complete auto-generated inventory of all 120 API endpoints in [docs/reference/routes.md](reference/routes.md).
