-- Historical POS sales tendered cash against the entire order. A split tender
-- can cover a smaller cash portion. Preserve every previously recorded amount.
ALTER TABLE orders RENAME COLUMN cash_received TO prior_cash_received;
ALTER TABLE orders ADD COLUMN cash_received INTEGER CHECK(cash_received IS NULL OR (channel='POS' AND cash_received>=0));
UPDATE orders SET cash_received=prior_cash_received WHERE prior_cash_received IS NOT NULL;
ALTER TABLE orders DROP COLUMN prior_cash_received;
ALTER TABLE orders ADD COLUMN session_id TEXT REFERENCES cash_sessions(id);
UPDATE orders SET session_id=COALESCE(
 (SELECT session_id FROM cash_movements m WHERE m.type='SALE' AND m.source_id=orders.id),
 (SELECT s.id FROM cash_sessions s WHERE s.user_id=orders.actor_id AND s.opened_at<=orders.created_at AND (s.closed_at IS NULL OR s.closed_at>=orders.created_at) ORDER BY s.opened_at DESC LIMIT 1)
) WHERE channel='POS';
DROP VIEW branch_payments;
CREATE TABLE payment_lines (
 id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id),
 method TEXT NOT NULL CHECK(method IN('CASH','BANK_TRANSFER','BANK_QR')), amount INTEGER NOT NULL CHECK(amount>=0),
 reference TEXT, actor_id TEXT NOT NULL REFERENCES users(id), confirmed_at TEXT NOT NULL, UNIQUE(order_id,method)
);
INSERT INTO payment_lines SELECT * FROM payments;
DROP TABLE payments;
ALTER TABLE payment_lines RENAME TO payments;
CREATE UNIQUE INDEX payment_reference_unique ON payments(method,reference) WHERE reference IS NOT NULL AND reference<>'' AND method<>'CASH';
CREATE TRIGGER payments_immutable_update BEFORE UPDATE ON payments BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PAYMENT'); END;
CREATE TRIGGER payments_immutable_delete BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT,'IMMUTABLE_PAYMENT'); END;
CREATE VIEW branch_payments AS SELECT * FROM payments WHERE order_id IN (SELECT id FROM branch_orders);
CREATE TABLE held_tickets (
 id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches(id), name TEXT NOT NULL, items TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL
);
CREATE TABLE stock_counts (
 id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches(id), variant_id TEXT NOT NULL REFERENCES variants(id),
 baseline INTEGER NOT NULL, counted INTEGER CHECK(counted>=0), actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, applied_at TEXT
);
CREATE TABLE transfers (
 id TEXT PRIMARY KEY, origin TEXT NOT NULL REFERENCES branches(id), destination TEXT NOT NULL REFERENCES branches(id),
 variant_id TEXT NOT NULL REFERENCES variants(id), quantity INTEGER NOT NULL CHECK(quantity>0), unit_cost INTEGER,
 dispatched_by TEXT NOT NULL REFERENCES users(id), dispatched_at TEXT NOT NULL, received_by TEXT REFERENCES users(id), received_at TEXT,
 CHECK(origin<>destination)
);


CREATE TABLE external_copies(run_id TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN('RUNNING','FAILED','COMPLETED')), recorded_at TEXT NOT NULL);
CREATE TABLE exchanges(return_id TEXT PRIMARY KEY REFERENCES returns(id), new_order_id TEXT NOT NULL UNIQUE REFERENCES orders(id), credit INTEGER NOT NULL CHECK(credit>=0));
