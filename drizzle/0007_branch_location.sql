ALTER TABLE store_config ADD COLUMN maps_url TEXT NOT NULL DEFAULT '';
ALTER TABLE store_config ADD COLUMN maps_embed TEXT NOT NULL DEFAULT '';
UPDATE store_config SET primary_color='#171717',version=version+1 WHERE primary_color='#23634c';
CREATE INDEX IF NOT EXISTS returns_by_order ON returns(order_id);
