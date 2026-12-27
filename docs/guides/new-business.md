# Set up a new business

The hosting operator completes [Installation](installation.md) first. Work through the following steps with the owner. One independent merchant gets one installation. Add locations of that same merchant under “Sucursales”.

## Define what the business sells and where

1. In “Configuración”, enter the public name and the required “WhatsApp del comercio” number, even if another branch has its own contact. Add the opening hours, privacy text and terms. Save the form and look for its confirmation before changing the sales profile. Add the logo and merchant QR if used. Open the public site and check the customer-facing text and images.
2. Review the default “Principal” branch. Give it the correct name, address, hours, WhatsApp number and fulfillment options. Create any additional branches. For WhatsApp, an example Bolivian mobile format is `59170000001`. Send a test message from a customer's device to confirm who receives it.
3. Set pickup, delivery zones and fees for each participating branch. Check a pickup quote and a delivery quote against the address and fee the owner expects. Record who will answer requests at each location.
4. Choose a starting sales profile in “Operación y disponibilidad”, review the individual switches, and save.

| Profile shown on screen | Customer experience |
| --- | --- |
| “Solo catálogo” | Customers browse products and prices. Online ordering is paused. |
| “Catálogo y pedidos online” | Customers browse and submit orders. |
| “Solo punto de venta” | Staff sell at the register. The public catalog is hidden. |
| “Tienda y punto de venta” | The storefront accepts requests and staff can sell at the register. |

Keep at least one payment method available for previously accepted orders. Use the channel switches to pause sales. The owner can change the switches later. Turning off “Catálogo público” displays a warning and pauses new online orders, including submissions from old links and open bags. Existing requests, including those awaiting confirmation, remain available to staff and keep their tracking links. “Punto de venta” has its own switch.

## Load the opening catalog

Select the intended branch in the administration header. Record physical opening quantities by SKU and branch. Agree on prices in Bs and whether average unit cost is known.

1. Open the product import screen and download its CSV template. Save your edited copy as comma-separated UTF-8 with its header row. Keep SKUs as text so spreadsheet software preserves leading zeros. Use up to 20,000 data rows and a file up to 16 MiB. The wizard checks all batches before the first write. It keeps a product’s variants together and asks you to confirm each batch of up to 500 rows. Closing the wizard preserves committed batches. Check recent imports before resuming with the remaining rows.
2. For **new** SKUs, use create mode. The row below creates one bottle variant at Bs 25.00, opening cost Bs 10.00, eight units and a minimum of three. A blank cost means unknown. A cost of zero records a known zero cost.

   ```csv
   nombre,sku,variante,grupo,precio_bs,costo_promedio_bs,existencias_unidades,minimo_unidades
   Botella,BOT-1,Única,,25.00,10.00,8,3
   ```

3. For a product with multiple variants, give each row a unique SKU, the same product name and group, and a distinct variant description or option combination. Verify the product and variant counts in the preview. Remove the example row if it is outside your assortment.
4. Review column mappings and the money unit. The Spanish template uses bolivianos. A historical inventory report with `price,avg_cost,on_hand,reserved` uses integer cents. Both `25.00` in Bs and `2500` in cents represent Bs 25.00. For unfamiliar headers, select the unit explicitly. Validate, correct the reported rows, and confirm the preview once.
5. For **existing** SKUs, choose update mode and map SKU plus price or minimum. Blank update cells keep the existing value. An explicit zero is a value. Use inventory movements, receipts or physical counts to change recorded stock. Verify a sample SKU in each affected branch.

Imported products are published. If you need a private preparation period, keep the catalog hidden until the owner approves it. Review photos, descriptions, categories, prices, active variants and branch availability before enabling online orders.

## Set stock rules, staff and payments

- For counted items, review opening stock, reserved units and the low-stock threshold. When a unit cost is unknown, margin reports will show that the calculation is incomplete. For items sold without counting, set whether the branch offers the item and whether it is available today. See the worked example in the [User manual](user-manual.md).
- In “Equipo”, create an individual account for each employee. Assign their role and branch access. Sellers handle sales and their drawers, inventory staff handle purchasing and stock, administrators handle operations and finance, and the owner controls configuration, team access and backups. Sign in as a staff member to check the branch selector and landing page.
- Enable the payment methods the business accepts. Verify the account or QR displayed to customers. Agree who checks the bank transaction before marking a transfer or QR payment as received. Set the expiry period for unconfirmed online requests.

## Rehearse and hand over

Use a separate practice installation for end-to-end test transactions. A checkout or refund in the live store writes to its financial history.

| Rehearsal | What the owner and operator should observe |
| --- | --- |
| Send a pickup and a delivery request | Correct branch, WhatsApp contact, delivery fee and working tracking link. The request appears in that branch's order queue. |
| Confirm one request and fulfill it | Counted units become reserved at confirmation, then leave physical stock on fulfillment. |
| Open a register, sell and close | Receipt, tender amounts, change and counted drawer agree. |
| Switch branches as a restricted employee | Only assigned branches are available and each shows its own stock and drawer. |
| Make a backup and restore it on a separate target | Owner can sign in, reconciliation passes and the restored records and images open. Follow [Backups, upgrades and recovery](maintenance-and-recovery.md). |

Record the live URL, release, branch contacts, enabled channels, backup location, last successful restore date and the person responsible for recovery. Give the owner access to the protected credentials and the [User manual](user-manual.md). Review the first real transaction against the branch, stock and drawer with the cashier.
