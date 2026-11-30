ALTER TABLE cargo_operational_events
  DROP CONSTRAINT cargo_operational_events_kind_check,
  DROP CONSTRAINT cargo_operational_events_outcome_check,
  DROP CONSTRAINT cargo_operational_events_check1,
  ADD CHECK (kind IN ('arrival','departure','handoff','issue','review','confirm_receipt','invalidate')),
  ADD CHECK (outcome IN ('pending_review','accepted','rejected','resolved','invalidated')),
  ADD CONSTRAINT cargo_operational_events_report_link_check CHECK ((kind IN ('review','confirm_receipt','invalidate')) = (report_id IS NOT NULL)),
  ADD COLUMN expected_cargo_sequence bigint CHECK (expected_cargo_sequence >= 0);

CREATE TABLE cargo_shipment_completions (
  tenant_id uuid NOT NULL,
  shipment_id uuid NOT NULL,
  request_id uuid NOT NULL,
  request_digest text NOT NULL CHECK (length(request_digest)=64),
  actor_account_id uuid NOT NULL,
  actor_membership_epoch uuid NOT NULL,
  actor_role text NOT NULL CHECK (actor_role IN ('owner','admin','dispatcher')),
  completed_at timestamptz NOT NULL,
  expected_cargo_sequence bigint NOT NULL CHECK (expected_cargo_sequence>=0),
  expected_operational_version integer NOT NULL CHECK (expected_operational_version>=0),
  summary jsonb NOT NULL,
  PRIMARY KEY (tenant_id,shipment_id),
  UNIQUE (tenant_id,request_id),
  FOREIGN KEY (tenant_id,shipment_id) REFERENCES cargo_shipments(tenant_id,id)
);
CREATE TRIGGER cargo_shipment_completions_immutable BEFORE UPDATE OR DELETE
ON cargo_shipment_completions FOR EACH ROW EXECUTE FUNCTION cargo_event_immutable();
