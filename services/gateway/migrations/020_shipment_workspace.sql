ALTER TABLE cargo_shipments
 ADD COLUMN archived_at TIMESTAMPTZ,
 ADD COLUMN deleted_at TIMESTAMPTZ,
 ADD COLUMN workspace_version INTEGER NOT NULL DEFAULT 0,
 ADD CONSTRAINT cargo_workspace_state CHECK (
   (archived_at IS NULL OR (status IN ('cancelled','completed') AND deleted_at IS NULL)) AND
   (deleted_at IS NULL OR status = 'draft'));
CREATE TABLE cargo_shipment_workspace_audit (
 tenant_id UUID NOT NULL,
 shipment_id UUID NOT NULL,
 request_id UUID NOT NULL,
 actor_account_id UUID NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('archive','restore','delete')),
 occurred_at TIMESTAMPTZ NOT NULL,
 PRIMARY KEY(tenant_id,request_id),
 FOREIGN KEY(tenant_id,shipment_id) REFERENCES cargo_shipments(tenant_id,id)
);
CREATE TRIGGER cargo_shipment_workspace_audit_immutable BEFORE UPDATE OR DELETE
 ON cargo_shipment_workspace_audit FOR EACH ROW EXECUTE FUNCTION cargo_event_immutable();
