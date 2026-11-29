ALTER TABLE orders ADD COLUMN cash_received INTEGER
  CHECK (cash_received IS NULL OR (channel='POS' AND cash_received>=total));
