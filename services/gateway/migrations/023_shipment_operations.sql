CREATE TABLE cargo_operational_events (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  shipment_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  expected_version integer NOT NULL CHECK (expected_version = version - 1),
  request_id uuid NOT NULL,
  request_digest text NOT NULL CHECK (length(request_digest) = 64),
  actor_account_id uuid NOT NULL,
  actor_membership_epoch uuid NOT NULL,
  actor_role text NOT NULL CHECK (actor_role IN ('owner','admin','dispatcher')),
  source text NOT NULL CHECK (source = 'MANUAL_USER'),
  kind text NOT NULL CHECK (kind IN ('arrival','departure','handoff','issue','review','confirm_receipt')),
  outcome text NOT NULL CHECK (outcome IN ('pending_review','accepted','rejected','resolved')),
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL,
  checkpoint jsonb,
  report_id uuid,
  reason text NOT NULL,
  note text,
  review_flags text[] NOT NULL,
  projection jsonb NOT NULL,
  FOREIGN KEY (tenant_id, shipment_id) REFERENCES cargo_shipments(tenant_id,id),
  UNIQUE (tenant_id, shipment_id, id),
  FOREIGN KEY (tenant_id, shipment_id, report_id)
    REFERENCES cargo_operational_events(tenant_id,shipment_id,id),
  UNIQUE (tenant_id, shipment_id, version),
  UNIQUE (tenant_id, request_id),
  UNIQUE (tenant_id, shipment_id, report_id),
  CHECK ((kind IN ('review','confirm_receipt')) = (report_id IS NOT NULL))
);

CREATE TRIGGER cargo_operational_events_immutable BEFORE UPDATE OR DELETE
ON cargo_operational_events FOR EACH ROW EXECUTE FUNCTION cargo_event_immutable();
