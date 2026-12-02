-- NULL denotes unknown measurement time. Gateway receipt remains separate.
ALTER TABLE telemetry_aovx_radio_resolution ALTER COLUMN measured_at DROP NOT NULL;
ALTER TABLE telemetry_aovx_radio_resolution ADD COLUMN cell_signature TEXT;
CREATE INDEX aovx_radio_cell_attempts ON telemetry_aovx_radio_resolution
  (binding_id, provider, cell_signature, attempted_at DESC)
  WHERE cell_signature IS NOT NULL AND attempted_at IS NOT NULL;
