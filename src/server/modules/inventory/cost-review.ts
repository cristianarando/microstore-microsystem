// Corrections are immutable zero-unit ledger entries. Historic sale and
// transfer rows retain their original value, including any fractional cents.
export const saleCost = `CASE WHEN typeof(i.unit_cost)='real'
  THEN (SELECT m.unit_cost FROM inventory_movements m WHERE m.variant_id=i.variant_id
      AND m.source_id=i.id AND m.type='COST_SALE' AND m.branch_id=o.branch_id)
  ELSE i.unit_cost END`;
export const transferCost = `CASE WHEN typeof(t.unit_cost)='real'
  THEN (SELECT m.unit_cost FROM inventory_movements m WHERE m.variant_id=t.variant_id
      AND m.source_id=t.id AND m.type='COST_TRANSFER' AND m.branch_id=t.destination)
  ELSE t.unit_cost END`;

export const unresolvedCosts = `
  SELECT 'stock:'||i.variant_id AS id, 'COST_STOCK' AS kind, i.variant_id AS source,
         i.variant_id, v.sku, i.on_hand AS quantity, i.avg_cost AS original, NULL AS reference
  FROM branch_inventory i JOIN variants v ON v.id=i.variant_id WHERE typeof(i.avg_cost)='real'
  UNION ALL
  SELECT 'sale:'||i.id,'COST_SALE',i.id,i.variant_id,i.sku,i.quantity,i.unit_cost,o.code
  FROM order_items i JOIN branch_orders o ON o.id=i.order_id
  WHERE typeof(i.unit_cost)='real' AND (${saleCost}) IS NULL
  UNION ALL
  SELECT 'transfer:'||t.id,'COST_TRANSFER',t.id,t.variant_id,v.sku,t.quantity,t.unit_cost,t.id
  FROM transfers t JOIN variants v ON v.id=t.variant_id
  WHERE t.destination=active_branch() AND typeof(t.unit_cost)='real' AND (${transferCost}) IS NULL`;
