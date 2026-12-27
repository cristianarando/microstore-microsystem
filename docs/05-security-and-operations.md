# 05 — Security & Self-Hosted Operations

## 1. Request Security & Authentication Pipeline

```mermaid
flowchart LR
  Req["Incoming HTTP Request"] --> Origin{"Valid Origin / Host (PUBLIC_ORIGIN)?"}
  Origin -->|"Invalid on mutation"| Block1["403 CSRF_REJECTED"]
  Origin -->|"Allowed"| RL{"Within rate_limits?"}
  RL -->|"Exceeded"| Block2["429 RATE_LIMITED"]
  RL -->|"Allowed"| Auth["Cookie Session Auth -> Validates sessions + users.active + auth_version"]
  Auth --> Role{"authorize(user, permission)"}
  Role -->|"Denied"| Block3["403 FORBIDDEN"]
  Role -->|"Granted"| Handler["Domain Handler + Idempotency + Audit"]
```

### Implemented security controls

- **Password hashing:** `@noble/hashes` `scrypt` (`passwordHash` + constant-time verification). Accounts enforce a **12-character minimum** password length.
- **Revocable opaque sessions & credential versioning:** Cookie tokens are stored by SHA-256 hash in `sessions`. Users can revoke all other active sessions from `/admin/cuenta`. Changing a password or toggling account status increments `account_security.password_version`, immediately invalidating prior sessions, pending recovery links, and unconfirmed MFA enrollments.
- **TOTP MFA & recovery codes:** RFC 6238 authenticator enrollment with single-use backup recovery codes stored solely as cryptographic digests (`recovery_codes`), protected by login and MFA rate limits.
- **Owner-assisted one-use recovery links:** The `OWNER` can issue single-use reset links from `/admin/equipo` for staff members to reset credentials at `/recuperar`.
- **Login lockout DoS mitigation:** Rate-limit keys combine IP and identity (`CLIENT_IP`) so repeated failed guesses from one IP do not lock out legitimate staff authenticating from another network.
- **Image sanitization (`media`):** Uploaded images (product photos, logos, merchant QR, private expense receipts) undergo size/type checks and bounded server-side re-encoding (`src/server/modules/media/png.ts`) to strip metadata and malformed chunks. Expense attachments require `ADMIN` or `OWNER` authentication and are never exposed publicly.
- **Origin & header hardening:** Mutation origin validation against `PUBLIC_ORIGIN`, `SameSite=Lax`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, and Content Security Policy (CSP) headers on HTML/SSR responses.

---

Tracking and recovery responses use `no-store`, `no-referrer` and `X-Robots-Tag: noindex, nofollow`. Treat a tracking link as a bearer credential. Avoid recording link paths, cookies, checkout payloads and reset fragments in proxy logs, metrics or support tickets. The owner should choose a tracking period before enabling it for an existing installation. Changing it also affects older closed orders. Keep a separate accounting retention policy for the underlying records.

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
| `AUTH_SECRET` | Yes | Protects authenticator enrollment secrets |
| `TRACKING_SECRET` | Yes | HMAC secret for public order tracking tokens (`/pedido/:token`) |
| `BACKUP_SECRET` | Yes | Deployment secret for AES-256-GCM backup encryption |
| `OPERATIONS_SECRET` | Yes | Operational secret guarding isolated database restoration |
| `TRACKING_RETENTION_DAYS` | Optional | Whole days from 1 to 3650 after fulfillment or cancellation. New setup files specify 90. Existing deployments without this setting retain their original link lifetime. |
| `EXTERNAL_BACKUP_DIR` | Optional | Absolute existing directory for verified portable backup copies |
| `TRUST_PROXY_IP` | Optional | Address of the reverse proxy trusted to forward client IP information |

On POSIX hosts, run the service with its own account. A pre-created `DATA_DIR` must be owned by that account and have mode `0700`. The runtime checks the directory and restricts SQLite files before opening them. On Windows, grant the service account and authorized administrators access through the directory's ACL.

---

## 4. Deployment, Daily Maintenance & Verification

Install the compiled release, configure a persistent data directory and set up the public origin using the [installation guide](guides/installation.md). The owner verifies physical stock, reservations, foreign keys and cash in “Respaldos e integridad”. The [maintenance guide](guides/maintenance-and-recovery.md) covers backup scheduling, external storage, retention and recovery drills.

For order notifications, the authenticated sales event stream at `GET /api/v1/admin/orders/events` uses 25-second heartbeats. It reconnects when service resumes after a restart. See the [HTTP route inventory](reference/routes.md).

## Upgrading and recovering a branch installation

The [upgrade and recovery procedure](guides/maintenance-and-recovery.md) includes the write cutoff, migration command, checks for Principal, rollback to a compatible release, and a worked restore configuration for the transfer client.
