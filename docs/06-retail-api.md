# Retail API contract and upgrade notes

All paths below are relative to `/api/v1`. The [generated route inventory](reference/routes.md) links each method to its handler. Apply the [role matrix](01-requirements.md), session and origin controls before processing a command. Send a stable `Idempotency-Key` with every retry of the same commercial intent. A different payload with a reused key can return `409 IDEMPOTENCY_CONFLICT`. A conflict requires review before changing the request.

## Branches and pages

Use `X-Branch-Id` for staff requests or the `branch` query for downloads. Only the owner can request a consolidated report or an installation-wide export. The editable catalog is always scoped to one branch. Audit data is installation-wide.

Paged lists accept `limit` from 1 to 200, default 100. Pass the opaque `X-Next-Cursor` as the next `cursor` with the same route, filters and branch. Stop when the header is absent. A repeated cursor is an error. Live lists can change between reads. Use the snapshot exports for accounting comparisons.

| Operation | Contract |
| --- | --- |
| `GET /admin/products` | Search with `q` across names, attributes, SKU, barcode and category. Optional selectors include `archived`, `sellable`, `category`, `variant_id`, `product_id` and branch-scoped `held_id`. Seller responses omit cost. |
| `GET /admin/stock-counts` and `GET /admin/transfers` | Pending work precedes history. Stable identifiers break timestamp ties. |
| `DELETE /pos/held/:id` | The creator or a finance user can discard a held ticket in the selected branch. This action creates no sale or stock movement. |
| `GET /admin/branches` | Owner responses include outstanding work. Deactivation checks the same conditions inside the write transaction. |
| `GET /admin/suppliers` | The local `purchase_count` and installation-wide boolean `has_history` have different scopes. An existing purchase prevents deletion. |
| `GET /admin/audit` | Filter with real local dates, actor ID, `public`, `system` or `unknown`. Search `q` includes request and entity identifiers. Older events can have a null branch. |

## Checkout and settlement

1. Send the requested variant IDs, quantities, expected prices and fulfillment choice to `POST /public/quote`. Carry its `branch_id` and the expected delivery fee into `POST /public/orders`, including a pickup at the only branch. Review changes to the location, price or fee before submitting another intent.
2. A successful request does not reserve stock. Confirmation checks the deadline against the current expiry policy, enabled payment methods, active variants, product status and branch availability. A deadline reached at confirmation produces a conflict. An archived line invalidates the entire confirmation. A configuration without a payment method fails with `422 PAYMENT_REQUIRED`.
3. Following an interrupted POS submission, `POST /pos/checkout/status` accepts the **same** checkout JSON, `Idempotency-Key`, `X-Checkout-Actor` and branch. It returns `{ "recorded": false }` or `{ "recorded": true, "code": "…" }` without writing a sale. An in-flight request can still complete after the lookup. Retry `POST /pos/checkout` with the original key and payload to recover or complete it.
4. Order lists and tracking use `refunded_amount` for money returned, `exchange_credit` for credit granted on the original order and `applied_credit` for credit used on its replacement. Subtract both refunded money and granted credit from the original amount due back. Use the refund ledger for money flows.
5. `GET /public/track/:token` includes `tracking_expires_at` when the installation has a deadline for a closed order. An expired link returns the same 404 as an unknown one. Tracking expiry never deletes the underlying record.

## Inventory valuation

Weighted receipts use integer products and division with half cents rounded upward. Receipt quantity plus prior stock is limited to one billion units. A known unit cost must fit 0 through 100,000,000 cents. Unknown cost remains unknown when mixed with nonempty stock. A receipt into an empty balance uses its incoming unit cost.

The owner can page through `GET /admin/inventory/cost-reviews` for legacy fractional cents in the selected branch. Transfer costs are reviewed at the destination. Send the row ID, its original cost as `expected`, its quantity, a supported integer cost and an 8 to 400 character reason to `POST /admin/inventory/cost-reviews`. Use a different key for each decision.

```json
{
  "id": "stock:example-variant",
  "expected": 1000.5,
  "quantity": 4,
  "cost": 1000,
  "reason": "Verified against the original invoice"
}
```

The transaction rejects stale rows and records a zero-quantity ledger entry with actor, evidence and previous value. An inventory review changes the current average only. Sale and transfer reviews preserve the original rows and supply corrected costs for reports, restocking and receipt. A missing sale valuation makes the margin incomplete. Check `cost_errors` separately from `recoverable` in `GET /admin/integrity`. Follow the [upgrade procedure](guides/maintenance-and-recovery.md) before confirming any reviews.

## Reports and exports

The inclusive dates `start` and `end` are ISO calendar dates in Bolivia. Reports support the following views.

| Request | Result |
| --- | --- |
| `GET /admin/reports` | Metrics for the requested window and the current low-stock page, total and optional `low_cursor`. Use that cursor on the same query. |
| `GET /admin/reports?view=low` | A standalone paged list with a separate cursor, branch, available stock, minimum, 30-day net units, units in transit, open purchases and suggested units. Owner consolidation may include a transfer option. |
| `GET /admin/reports?view=shifts` | Drawers overlapping the window in the selected branch, with ledger and counted balances. |
| `GET /admin/reports?view=reconciliation` | Orders created in the window and their current settlement. Optional `session` restricts to originating POS sales. A positive `sale_difference` represents an uncovered delivered amount. A positive `refund_difference` is an outstanding refund. |

`GET /admin/exports/:resource` streams a single read snapshot in pages of 200 rows. An idle write times out after 60 seconds. Check for a successful, complete download before consuming the file. `X-Export-Version` is 2 and `X-Export-Scope` is `branch`, `all` or `global`. Default JSON arrays and `format=csv` contain the full history for the scope. Request `consolidated=1` explicitly for all branches.

Use `format=report&start=2026-01-01&end=2026-01-31` for a period statement. The JSON object contains `metadata`, `rows` and a final `summary` with counts and exact total cents serialized as decimal strings, including `by_branch`. Orders use the fulfillment date and include only delivered sales. Payments use confirmation time, returns and refunds use creation time, and expenses use the incurred date. Compare each resource against the corresponding gross amount before computing net amounts. Customer and stock lists have no period statement.

The catalog wizard accepts 16 MiB and 20,000 rows per file. The preview and commit APIs retain their 500-row transaction limit. The wizard validates every batch before enabling the first commit. Each commit revalidates its batch. If later batches fail, already committed batches remain recorded. Use only the branch catalog for rebuilding grouped products. Import SKUs as text to preserve leading zeros.
