ALTER TABLE orders ADD COLUMN delivery_zone_id TEXT REFERENCES delivery_zones(id);
ALTER TABLE orders ADD COLUMN delivery_zone_name TEXT;
CREATE INDEX idx_customers_identity ON customers(substr(phone,-8), name COLLATE NOCASE);
UPDATE idempotency SET request_hash='retired' WHERE scope='team-add' OR scope LIKE 'password-reset:%' OR scope LIKE 'account-password:%';
