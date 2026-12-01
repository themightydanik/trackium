CREATE TABLE telemetry_aovx_radio_resolution (
  packet_id BIGINT PRIMARY KEY REFERENCES telemetry_aovx_packet_events(packet_id),
  binding_id UUID NOT NULL REFERENCES telemetry_aovx_device_bindings(id),
  measured_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  attempted_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','attempted','resolved','unresolved')),
  provider TEXT,
  failure TEXT,
  position JSONB
);
CREATE INDEX aovx_radio_pending ON telemetry_aovx_radio_resolution(packet_id) WHERE status='pending';
CREATE INDEX aovx_radio_budget ON telemetry_aovx_radio_resolution(attempted_at) WHERE attempted_at IS NOT NULL;
CREATE INDEX aovx_radio_binding_history ON telemetry_aovx_radio_resolution(binding_id, packet_id DESC);
