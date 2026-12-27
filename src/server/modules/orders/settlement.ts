export const settlementColumns = `COALESCE((SELECT SUM(r.amount) FROM returns r WHERE r.order_id=o.id),0) AS returned_amount,
  COALESCE((SELECT f.amount FROM refunds f WHERE f.order_id=o.id),0)
    + COALESCE((SELECT SUM(f.amount) FROM returns r JOIN refunds f ON f.return_id=r.id WHERE r.order_id=o.id),0) AS refunded_amount,
  COALESCE((SELECT SUM(x.credit) FROM exchanges x JOIN returns r ON r.id=x.return_id WHERE r.order_id=o.id),0) AS exchange_credit,
  (SELECT x.credit FROM exchanges x WHERE x.new_order_id=o.id) AS applied_credit`;
