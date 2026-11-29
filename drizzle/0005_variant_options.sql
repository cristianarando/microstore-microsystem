ALTER TABLE variants ADD COLUMN options_json TEXT CHECK(options_json IS NULL OR json_valid(options_json));
ALTER TABLE variants ADD COLUMN option_key TEXT;
CREATE UNIQUE INDEX variants_product_options ON variants(product_id,option_key) WHERE option_key IS NOT NULL;
