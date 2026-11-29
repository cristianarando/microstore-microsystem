export const settlementColumns = `COALESCE((SELECT SUM(r.amount) FROM returns r WHERE r.order_id=o.id),0) AS returned_amount,
  COALESCE((SELECT SUM(f.amount) FROM refunds f LEFT JOIN returns r ON r.id=f.return_id
    WHERE f.order_id=o.id OR r.order_id=o.id),0) AS refunded_amount`;
