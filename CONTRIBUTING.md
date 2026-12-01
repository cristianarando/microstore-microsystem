# Contribution and review workflow

Start with the [architecture guide](docs/03-c4-architecture.md), [requirements](docs/01-requirements.md) and [data model](docs/04-data-model.md). This repository contains the implementation and review material; it does not imply an external support service or grant a new software license.

## Before changing behavior

Reproduce the issue in isolated data and identify the affected route, permission and invariant. Keep UI/error text Spanish and code/comments/docs English. Preserve exact cents, integer quantities, transactional stock/reservation guards, append-only commercial evidence and retained financial intent.

Never commit actual credentials, `.env`, local database/bucket state, generated personal traces or merchant exports. Do not edit applied SQL migrations; append a reviewed migration and verify upgrade/recovery behavior. Do not add paid messaging/authentication providers for the existing TOTP implementation.

## Validation

Run checks appropriate to the change. Relevant commands are `pnpm check`, `pnpm test`, `pnpm test:e2e`, `pnpm build`, `node scripts/verify-artifact.mjs` and `pnpm docs:check`. A documentation-only change does not need an unrelated repeat of all financial browser transactions. Regenerate `pnpm docs:reference` when routes or migrations change, then review the generated diff.

For a user-visible change, update the relevant [operator or user guide](docs/guides/README.md), API contract and changelog. Preserve evidence timestamps: do not relabel an old report as a new test run. Browser checks use disposable isolated fixtures and must not mutate merchant production records.

## Review notes

Describe the concrete problem, final behavior, affected data/permissions and validation performed. Include an anonymized reproduction and relevant request IDs for defects. State any unresolved deployment/hardware/external-service acceptance explicitly. Do not claim automatic bank/WhatsApp actions or a security certification that this system does not implement.
