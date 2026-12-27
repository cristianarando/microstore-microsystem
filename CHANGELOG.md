# Changelog

## Unreleased

- Keep weighted inventory costs in integer cents and let the owner review historic fractions through permanent ledger entries. Detect incomplete drawer closings.
- Separate exchange credit and cash refunds, enforce quoted branches and validate product, tender and deadline conditions at confirmation.
- Expose branch closure blockers, prioritize pending counts and transfers, and add an audited cancellation for held tickets.
- Search paged register, product and inventory lists on the server. Offer branch-level replenishment suggestions, shift reconciliation and verifiable financial statements.
- Preview large catalog files in complete product groups. Preserve SKUs between the Spanish template and inventory export.
- Add a read-only register status lookup, shared-device controls and configurable public tracking expiry.
- Protect daily recovery points, retry external copies, flag overdue backups and retain branch and source context in the audit log.
- Update Hono and Vitest. See the [API and migration notes](docs/06-retail-api.md) and [operator checklist](docs/guides/maintenance-and-recovery.md).

## 1.1.0 — Configurable branch operations

- Ship English installation, onboarding, user and recovery manuals in the runtime ZIP and [repository guide index](docs/guides/README.md).
- Share checkout and partial-return logic across sales channels and separate order, inventory, catalog and backup handlers by operation.
- Add Spanish catalog exchange and SKU price updates with unit selection and preview.
- Migrate historical stock, live orders and cash sessions to Principal. Add branch grants, branch-aware alerts, delivery zones and reporting.
- Add editable sales profiles, per-product counting, manual branch availability, physical counts and two-stage transfers.
- Add manual split tenders, held tickets, optional POS customer selection and linked variant exchanges.
- Publish verified external backup directories compatible with the existing restore client. Surface release and copy status in the owner dashboard.

## Featured carousel correction

- Separate the home page’s bounded “Destacados” carousel from the complete searchable catalog at `/catalogo`.
- Add responsive horizontal scrolling, accessible previous/next controls, keyboard access and category deep links.
- Extend the browser scenario to verify the eight-product limit, full catalog access, carousel boundaries and category reload persistence.

## Editorial interface

- Adapt the storefront to the supplied monochrome reference: dark cover, horizontal navigation, visual categories, compact catalog actions, editorial links and structured contact/footer sections.
- Apply the neutral theme to administration, POS, forms, tracking and account screens while retaining semantic status colors.
- Use actual merchant categories, photos and contact settings; preserve variant selection, cart recovery, quotes and all transactional behavior.
- Add responsive category/header/browser coverage; update the source review package without publishing to the merchant URL.

## 1.0.0 source review corrections

- Correct cumulative discount allocation, large encrypted snapshot encoding and Unicode pagination.
- Invalidate stale reset links and pending MFA enrollments on credential/status changes; guard concurrent MFA state transitions and rate-limit enrollment confirmation.
- Enforce enabled payment methods on online collections and isolate retained POS responses by cashier, including legacy key migration.
- Extend regression coverage to 71 runtime/domain/client/route tests and 25 browser scenarios, including closed-cash-session restoration.
- Record the review, evidence and operational boundaries in English. This review package has not been deployed to the merchant installation.

## Documentation handbook

- Complete English installation, module-by-module operations, configuration/roles, CSV, reports, MFA, development, testing, troubleshooting, costs and deployment/recovery guidance.
- Generate a source-linked inventory of every HTTP handler and a full schema dictionary from isolated migrations.
- Add a manual review workbook, reusable documentation checks and a source package suitable for code-editor review.
- Correct earlier notes about pagination, CSV grouping, recovery and operational prerequisites; keep runtime behavior unchanged.

## 1.0.0 browser acceptance correction

- Fix every admin/POS section resolving to the missing-section fallback by moving the shared layout to a single route tree with an outlet.
- Add 20 route regression cases and 23 Chromium UI scenarios backed by isolated D1/R2; collect mobile/desktop/print screenshots and automated WCAG results across every authenticated screen and the catalog.
- Correct accessible field names, low-contrast stock hints/account initials, offline login status, handled Spanish connection/clipboard feedback, and quote recovery when catalog prices are unchanged.
- Add repeatable browser testing and retained reports/artifacts to CI. Preserve the merchant database and existing installation credentials.

## 1.0.0

- Complete account controls: self-service password changes, revocable sessions, TOTP MFA, digest-only recovery codes and one-use owner-assisted recovery links.
- Harden raster uploads through bounded server-side decompression, CRC validation, pixel decoding and metadata-free re-encoding; keep expense images private.
- Add exact integer valuation/refund rules, stable keyset list pagination and streaming JSON/CSV exports.
- Complete variant activation, multi-line purchases, pending-quantity cancellation, payment/delivery controls and maintenance mode.
- Add server quotes, product SEO/canonical/Open Graph/JSON-LD, sitemap/robots and a safe versioned PWA shell.
- Preserve financial/order retry intent until durable UI recovery state is recorded.
- Add encrypted business/media backups, resumable isolated restoration, reconciliation, operational tools and scheduled-handler implementation.
- Verify local automated tests and a hosted D1/R2 import/concurrency/cash/return/restore drill. Record outstanding merchant, physical-device and hosting acceptance requirements explicitly.
