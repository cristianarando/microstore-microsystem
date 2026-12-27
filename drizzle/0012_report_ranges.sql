-- The split tender table rebuild replaced the original date index.
CREATE INDEX payments_date ON payments(confirmed_at);
CREATE INDEX inbound_transfers ON transfers(destination,variant_id) WHERE received_at IS NULL;
CREATE INDEX inbound_purchase_lines ON purchase_items(variant_id,purchase_id);
CREATE INDEX sales_by_variant ON order_items(variant_id,order_id);
