CREATE TABLE branches (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)),
  address TEXT NOT NULL DEFAULT '', whatsapp TEXT NOT NULL DEFAULT '', hours TEXT NOT NULL DEFAULT '',
  maps_url TEXT NOT NULL DEFAULT '', maps_embed TEXT NOT NULL DEFAULT '',
  pickup_enabled INTEGER NOT NULL DEFAULT 1 CHECK(pickup_enabled IN(0,1)),
  delivery_enabled INTEGER NOT NULL DEFAULT 1 CHECK(delivery_enabled IN(0,1))
);
INSERT INTO branches(id,name) VALUES('principal','Principal');
UPDATE branches SET (address,whatsapp,hours,maps_url,maps_embed,pickup_enabled,delivery_enabled)=
 (SELECT address,whatsapp,hours,maps_url,maps_embed,pickup_enabled,delivery_enabled FROM store_config WHERE id=1)
 WHERE EXISTS(SELECT 1 FROM store_config);
CREATE TRIGGER principal_contact_insert AFTER INSERT ON store_config BEGIN
 UPDATE branches SET address=NEW.address,whatsapp=NEW.whatsapp,hours=NEW.hours,maps_url=NEW.maps_url,maps_embed=NEW.maps_embed,
 pickup_enabled=NEW.pickup_enabled,delivery_enabled=NEW.delivery_enabled WHERE id='principal';
END;
CREATE TRIGGER principal_contact_update AFTER UPDATE OF address,whatsapp,hours,maps_url,maps_embed ON store_config BEGIN
 UPDATE branches SET address=NEW.address,whatsapp=NEW.whatsapp,hours=NEW.hours,maps_url=NEW.maps_url,maps_embed=NEW.maps_embed WHERE id='principal';
END;
CREATE TABLE staff_branches(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, branch_id TEXT NOT NULL REFERENCES branches(id), PRIMARY KEY(user_id,branch_id));
INSERT INTO staff_branches SELECT id,'principal' FROM users;
CREATE TRIGGER staff_first_branch AFTER INSERT ON users WHEN NOT EXISTS(SELECT 1 FROM restore_state) BEGIN
 INSERT INTO staff_branches VALUES(NEW.id,'principal');
END;
ALTER TABLE inventory RENAME TO inventory_before_branches;
CREATE TABLE inventory (
 variant_id TEXT NOT NULL REFERENCES variants(id), on_hand INTEGER NOT NULL DEFAULT 0 CHECK(on_hand BETWEEN 0 AND 1000000000),
 reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved BETWEEN 0 AND on_hand), avg_cost INTEGER CHECK(avg_cost>=0),
 branch_id TEXT NOT NULL DEFAULT 'principal' REFERENCES branches(id),
 offered INTEGER NOT NULL DEFAULT 1 CHECK(offered IN(0,1)), available_today INTEGER NOT NULL DEFAULT 1 CHECK(available_today IN(0,1)),
 PRIMARY KEY(variant_id,branch_id)
);
INSERT INTO inventory(variant_id,on_hand,reserved,avg_cost) SELECT variant_id,on_hand,reserved,avg_cost FROM inventory_before_branches;
DROP TABLE inventory_before_branches;
ALTER TABLE products ADD COLUMN counted INTEGER NOT NULL DEFAULT 1 CHECK(counted IN(0,1));
ALTER TABLE order_items ADD COLUMN counted INTEGER NOT NULL DEFAULT 1 CHECK(counted IN(0,1));
ALTER TABLE store_config ADD COLUMN catalog_enabled INTEGER NOT NULL DEFAULT 1 CHECK(catalog_enabled IN(0,1));
ALTER TABLE store_config ADD COLUMN orders_enabled INTEGER NOT NULL DEFAULT 1 CHECK(orders_enabled IN(0,1));
ALTER TABLE store_config ADD COLUMN pos_enabled INTEGER NOT NULL DEFAULT 1 CHECK(pos_enabled IN(0,1));
ALTER TABLE orders ADD COLUMN branch_id TEXT NOT NULL DEFAULT 'principal';
CREATE INDEX orders_branch ON orders(branch_id);
CREATE TRIGGER orders_branch_exists BEFORE INSERT ON orders WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id) BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
ALTER TABLE cash_sessions ADD COLUMN branch_id TEXT NOT NULL DEFAULT 'principal';
CREATE INDEX cash_sessions_branch ON cash_sessions(branch_id);
CREATE TRIGGER cash_sessions_branch_exists BEFORE INSERT ON cash_sessions WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id) BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
ALTER TABLE purchases ADD COLUMN branch_id TEXT NOT NULL DEFAULT 'principal';
CREATE INDEX purchases_branch ON purchases(branch_id);
CREATE TRIGGER purchases_branch_exists BEFORE INSERT ON purchases WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id) BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
ALTER TABLE expenses ADD COLUMN branch_id TEXT NOT NULL DEFAULT 'principal';
CREATE INDEX expenses_branch ON expenses(branch_id);
CREATE TRIGGER expenses_branch_exists BEFORE INSERT ON expenses WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id) BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
ALTER TABLE inventory_movements ADD COLUMN branch_id TEXT NOT NULL DEFAULT 'principal';
CREATE INDEX inventory_movements_branch ON inventory_movements(branch_id);
CREATE TRIGGER inventory_movements_branch_exists BEFORE INSERT ON inventory_movements WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id) BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
ALTER TABLE delivery_zones ADD COLUMN branch_id TEXT NOT NULL DEFAULT 'principal';
CREATE INDEX delivery_zones_branch ON delivery_zones(branch_id);
CREATE TRIGGER delivery_zones_branch_exists BEFORE INSERT ON delivery_zones WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id) BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
ALTER TABLE import_jobs ADD COLUMN branch_id TEXT NOT NULL DEFAULT 'principal';
CREATE INDEX import_jobs_branch ON import_jobs(branch_id);
CREATE TRIGGER import_jobs_branch_exists BEFORE INSERT ON import_jobs WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id) BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
DROP INDEX one_open_register;
CREATE UNIQUE INDEX one_open_register ON cash_sessions(branch_id,register_name) WHERE closed_at IS NULL;
CREATE VIEW branch_inventory AS SELECT i.*,p.counted,
 CASE WHEN i.offered=0 OR i.available_today=0 THEN 0 WHEN p.counted=0 THEN 10000 ELSE i.on_hand-i.reserved END AS available
 FROM inventory i JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id WHERE branch_id=active_branch() OR active_branch()='*';
CREATE VIEW catalog_availability AS SELECT variant_id,MAX(CASE WHEN offered AND available_today THEN CASE WHEN counted THEN on_hand-reserved ELSE 10000 END ELSE 0 END) AS available
 FROM inventory JOIN branches b ON b.id=branch_id JOIN variants v ON v.id=variant_id JOIN products p ON p.id=v.product_id WHERE b.active=1 AND offered=1 GROUP BY variant_id;
CREATE VIEW branch_orders AS SELECT * FROM orders WHERE branch_id=active_branch() OR active_branch()='*';
CREATE VIEW branch_cash_sessions AS SELECT * FROM cash_sessions WHERE branch_id=active_branch() OR active_branch()='*';
CREATE VIEW branch_purchases AS SELECT * FROM purchases WHERE branch_id=active_branch() OR active_branch()='*';
CREATE VIEW branch_expenses AS SELECT * FROM expenses WHERE branch_id=active_branch() OR active_branch()='*';
CREATE VIEW branch_inventory_movements AS SELECT * FROM inventory_movements WHERE branch_id=active_branch() OR active_branch()='*';
CREATE VIEW branch_delivery_zones AS SELECT * FROM delivery_zones WHERE branch_id=active_branch() OR active_branch()='*';
CREATE VIEW branch_import_jobs AS SELECT * FROM import_jobs WHERE branch_id=active_branch() OR active_branch()='*';
CREATE VIEW branch_returns AS SELECT * FROM returns WHERE order_id IN (SELECT id FROM branch_orders);
CREATE VIEW branch_payments AS SELECT * FROM payments WHERE order_id IN (SELECT id FROM branch_orders);
CREATE VIEW branch_refunds AS SELECT * FROM refunds WHERE order_id IN (SELECT id FROM branch_orders) OR return_id IN (SELECT id FROM branch_returns);
CREATE VIEW branch_attachments AS SELECT * FROM attachments WHERE expense_id IN (SELECT id FROM branch_expenses);
CREATE VIEW branch_purchase_items AS SELECT * FROM purchase_items WHERE purchase_id IN (SELECT id FROM branch_purchases);


CREATE TRIGGER other_branch_balances AFTER INSERT ON inventory WHEN NOT EXISTS(SELECT 1 FROM restore_state) BEGIN
 INSERT OR IGNORE INTO inventory(variant_id,branch_id) SELECT NEW.variant_id,id FROM branches WHERE id<>NEW.branch_id;
END;
CREATE TRIGGER new_branch_balances AFTER INSERT ON branches WHEN NOT EXISTS(SELECT 1 FROM restore_state) BEGIN
 INSERT INTO inventory(variant_id,branch_id) SELECT id,NEW.id FROM variants;
END;

CREATE INDEX IF NOT EXISTS orders_customer_branch ON orders(customer_id,branch_id);
CREATE VIEW branch_customers AS SELECT c.* FROM customers c WHERE
 EXISTS(SELECT 1 FROM branch_orders o WHERE o.customer_id=c.id) OR
 (active_branch() IN ('principal','*') AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.customer_id=c.id));

CREATE TRIGGER reassigned_zone_branch_exists BEFORE UPDATE OF branch_id ON delivery_zones
WHEN NOT EXISTS(SELECT 1 FROM branches WHERE id=NEW.branch_id AND active=1)
BEGIN SELECT RAISE(ABORT,'UNKNOWN_BRANCH'); END;
