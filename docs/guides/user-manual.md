# User manual

Sign in at `/admin`. Sellers can also open `/pos`. Check the branch in the header before working with stock, orders, customers or cash. If a location is missing, ask the owner to review your assignment under “Equipo”. In “Mi cuenta”, you can change your password, manage your sessions and enroll an authenticator. Store the recovery codes privately.

## Sell at the counter

1. In “Caja”, choose “Abrir caja”, identify the drawer and enter the physical opening float. Confirm that the correct branch and an open session appear in the POS.
2. Press **F2** to search by name, SKU or barcode. Choose the variant, enter the quantity and optionally select a customer. To set a basket aside, name it and select “Pausar ticket”. With an empty basket, use “Retomar” to reopen it. A paused ticket records neither a payment nor a stock reservation. Staff should recheck availability and prices when resuming a ticket.
3. Select “Cobrar” and review the total. The owner or an administrator can apply a discount. If the price or available quantity changed, review the revised ticket and confirm again.
4. Select the tender or split it between the enabled methods. Verify each QR or transfer in the receiving bank account, enter its reference as required, and confirm receipt. For a **Bs 100** sale paid with **Bs 30 in cash and Bs 70 by QR**, enter Bs 30 as the cash portion. If the customer gives you Bs 50, record Bs 50 tendered and give Bs 20 change. The drawer increases by Bs 30.
5. Confirm once and keep the sale code. Print the receipt from the success screen or order details. This is the store's sales receipt. Handle any separate fiscal invoicing through the business's invoicing process.

**If the connection drops during checkout**, keep the same browser, cashier and branch. Reconnect and use the pending sale's verification or retry action. Check the result and receipt before trying to charge the customer again. Clearing site data or starting a different ticket can remove the local context needed to recover a pending response.

## Take and fulfill an online order

A shopper opens `/catalogo`, chooses a variant and quantity, then opens “Mi bolsa” at `/carrito`. They choose a branch and pickup or delivery, review any zone fee, and submit. They can use the WhatsApp handoff to contact the shop and the private tracking link to check the recorded request.

1. Open “Pedidos” in the receiving branch. Find the request by its code. Review the customer's details, items, branch, collection or delivery instructions and total.
2. Confirm the request when you can fulfill it. A new request awaiting confirmation holds no units. Confirmation reserves the counted units at that branch. An unconfirmed request can expire during scheduled maintenance after the configured expiry period.
3. Prepare it, mark it ready, then record dispatch for delivery or handover for pickup. Use the manual collection action once money has been received. Complete the order when the customer has the goods. Check its history and payment status if the handover or connection was interrupted.
4. If cancelling, enter a reason. When goods have been sent for delivery, confirm they physically came back before returning the order to ready or cancelling it. For a paid cancellation, record the refund after the money has been returned.

Existing tracking links and outstanding orders remain usable when the owner pauses new online requests. If a shopper cannot place a **new** order, check the sales switches, branch, fulfillment options and item availability.

## Handle a return, refund or exchange

An owner or administrator opens the original fulfilled sale in its original branch. Select the line and the number of units actually returned. Check previous returns and enter the reason. Select restocking when the units are fit to resell and eligible to return to counted stock.

- **Return and refund.** Register the return, then record the money actually returned, its method and reference. Partial returns use the original net line amount, including its allocated discount. The order records the returned units and the refund separately.
- **Exchange.** Choose “Cambiar variante”, the quantity and an available replacement. Review the original return value, current replacement price and difference. For example, a Bs 25 return exchanged for a Bs 30 variant requires a Bs 5 collection. If the difference is negative, return the amount shown. Verify the money movement before confirming. The original sale retains the linked exchange and history.
- **Cash refund.** Use the correct branch and an open drawer with sufficient cash. Check the cash movement and the order history after confirmation.

## Receive and count stock

| Action | What to do | What changes |
| --- | --- | --- |
| Receive a purchase | Open the branch's purchase order. Record only the quantities received and their cost. Receive the rest later or cancel the unreceived remainder. | Receipt increases physical stock and updates weighted average cost. |
| Adjust stock | Select the correct branch and SKU, enter the difference and a reason. | The branch ledger records the adjustment and actor. |
| Count a variant | In “Inventario”, choose “Iniciar conteo físico”. Count and record the units on hand at the start of the count. Apply the observation once. | The adjustment is the difference from the saved opening balance. Sales after the count are preserved. |
| Transfer stock | From the origin, use “Despachar traslado” and specify the destination, SKU and units. The recipient checks the shipment, switches to the destination and records receipt. | Dispatch removes the units from the origin. Receipt adds them to the destination and closes the transfer. |

**Count example.** The saved opening balance is eight and you physically count seven. Two are then sold before you apply the count. The system applies the difference of −1 to the current six and leaves five on hand.

**A product sold without counting.** As the owner, open its product settings and choose “Vender sin conteo”. Resolve the listed orders, reservations, transfers, physical counts or purchases at each affected branch first. If Centro has eight units, switching mode retains eight as the last known balance and records who changed the mode and when. Staff control availability manually and subsequent sales do not deduct units. An item marked sold out stays that way until staff enable it again. To enable counting again, choose “Activar conteo” and enter the current physical quantity for every listed branch and variant. If Centro now has five, the new operating balance is five and the ledger records a reactivation adjustment of −3. Earlier movements remain in its history.

## Review stock and costs

Search “Inventario” by SKU or barcode. Use the next page to see more matches. Unfinished transfers and counts appear first. To retire a branch, clear its open orders, drawers, counts, pending purchases, transfers and held tickets. A cashier can cancel their own held ticket. The owner or an administrator can cancel others in the same branch. Confirm the ticket before removing it.

For a replenishment review, open “Reportes” and check the branch, free units, minimum, last 30 days of net units sold, incoming transfers and outstanding purchase quantities. A suggested quantity brings projected availability to one unit above the minimum. The owner can review another branch with a surplus in the consolidated view. Selecting a branch changes the active location in that tab. Verify the source, destination and quantity before dispatch.

Only the owner can confirm a fractional cost in “Conciliar costos históricos de esta sucursal”. Keep a backup and use a supplier invoice or the original movement history. Enter the verified price per unit in Bs and document the evidence. Review incoming transfers at the destination. A correction records a permanent movement of zero units. Stock reviews change the current average. Sales reviews supply the cost for margin and subsequent restocking. A transfer review supplies the cost for receipt. A review never changes the price paid or the original sale or transfer. Review the current average separately for transfers already received. A missing cost remains unknown until supported by evidence.

## Close the shift

In “Caja”, review the register, cashier, opening float, cash sales, refunds and any manual movements. Enter a reason for cash added or removed. Compare QR and transfer totals with bank confirmations. Count physical cash and enter it under “Arqueo y cierre de caja”. Record the reason for any difference and choose “Confirmar cierre”. Check expected, counted and difference in the session history.

Owners and administrators can review reports for an accessible branch. The owner can also view consolidated figures for the same dates. Include branch and date range when sharing a report. A QR payment contributes to sales and bank tender totals. Only its cash counterpart, if any, belongs in the physical drawer.

### Review discrepancies and exports

Open “Conciliación de la sucursal” in “Reportes” to see orders **created** in the selected dates and their settlement through today. Select a shift to restrict the list to sales originating in that POS drawer. Open the order code to check a discrepancy. Compare physical cash with the drawer ledger. A credit toward a replacement settles part of the original return. Only the amount actually handed back counts as a money refund. An exchange of Bs 25 for Bs 16 gives Bs 16 of credit and Bs 9 of money back.

For the selected dates, the owner can download “Resumen y detalle del período” for delivered sales, payments, returns, refunds or expenses. Check the time field, rows and per-branch totals. The ordinary JSON and CSV links export the full history for the selected scope. Audit history covers the installation. Keep exports private.

### Shared devices and uncertain sales

Enable “Dispositivo compartido” before handing a terminal to another user. This clears saved confirmations and shows a new confirmation only in memory for up to five minutes. Close the confirmation before handoff. In normal mode the browser expires the web confirmation after 24 hours and cashier receipts after eight hours. Signing out clears the register receipts. Use distinct browser profiles for shared equipment and close private tracking tabs.

Keep unresolved checkouts in the same browser until verified. An automatic POS status lookup cannot create a sale. “Verificar cobro” uses the original request to recover its receipt or complete a missing sale. Avoid clearing site data or asking for payment again. Check the order and cash movement before starting a new sale after a network interruption.

## Common questions on shift

| Symptom | Where to look |
| --- | --- |
| A shopper can see prices but cannot send an order | Owner checks “Catálogo público”, “Pedidos online” and the selected branch's pickup, delivery and availability settings. |
| A SKU exists but the register cannot add it | Check active branch, whether the variant is active, branch availability, and counted units already reserved. |
| A bank payment appears missing from cash | Check the tender breakdown and bank reference. The drawer tracks physical cash. |
| A password or authenticator was lost | Use a saved one-time recovery code if available. Staff can ask the owner for an account recovery link. |
| The owner sees an overdue backup or reconciliation error | Open “Respaldos e integridad”, record the time and affected counters and contact the hosting operator. Follow [Backups, upgrades and recovery](maintenance-and-recovery.md). |
