ALTER TABLE cargo_shipments
 ADD COLUMN creation_request_id UUID,
 ADD COLUMN creation_request_hash TEXT,
 ADD CONSTRAINT cargo_creation_receipt CHECK (
   (creation_request_id IS NULL AND creation_request_hash IS NULL) OR
   (creation_request_id IS NOT NULL AND creation_request_hash IS NOT NULL)
 ),
 ADD UNIQUE (tenant_id, creation_request_id);
