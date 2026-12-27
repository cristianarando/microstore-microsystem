-- Preserve historical events verbatim. NULL means global or not recorded.
ALTER TABLE audit_logs ADD COLUMN branch_id TEXT REFERENCES branches(id);
CREATE INDEX audit_by_branch ON audit_logs(branch_id,created_at);
CREATE INDEX exchanges_by_replacement ON exchanges(new_order_id);
