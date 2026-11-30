CREATE INDEX cargo_events_timeline ON cargo_events (tenant_id, shipment_id, recorded_at DESC, id DESC);
CREATE INDEX cargo_operations_timeline ON cargo_operational_events (tenant_id, shipment_id, received_at DESC, id DESC);
CREATE INDEX cargo_proofs_timeline ON cargo_proofs (tenant_id, shipment_id, id);
