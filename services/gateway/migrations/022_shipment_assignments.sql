ALTER TABLE customer_members
  DROP CONSTRAINT customer_members_role_check,
  ADD CONSTRAINT customer_members_role_check
    CHECK (role IN ('owner','admin','dispatcher','viewer','driver','warehouse')),
  ADD COLUMN assignment_epoch uuid NOT NULL DEFAULT gen_random_uuid();

-- Promotion, demotion and membership recreation must not revive old grants.
CREATE FUNCTION rotate_customer_assignment_epoch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.assignment_epoch := gen_random_uuid();
  RETURN NEW;
END;
$$;

CREATE TRIGGER customer_assignment_role_change
BEFORE UPDATE OF role ON customer_members
FOR EACH ROW WHEN (OLD.role IS DISTINCT FROM NEW.role)
EXECUTE FUNCTION rotate_customer_assignment_epoch();

CREATE TABLE cargo_shipment_assignments (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  shipment_id uuid NOT NULL,
  account_id uuid NOT NULL,
  assignment_epoch uuid NOT NULL,
  category text NOT NULL CHECK (category IN ('driver','warehouse')),
  checkpoint_id uuid,
  task text CHECK (task IN ('pickup','receiving')),
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  revoked_at timestamptz,
  revoked_by uuid,
  FOREIGN KEY (tenant_id, shipment_id) REFERENCES cargo_shipments(tenant_id,id),
  CHECK ((category='driver' AND checkpoint_id IS NULL AND task IS NULL)
      OR (category='warehouse' AND checkpoint_id IS NOT NULL AND task IS NOT NULL)),
  CHECK (valid_until IS NULL OR valid_until > valid_from),
  CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);

CREATE INDEX cargo_field_assignments_lookup
  ON cargo_shipment_assignments (tenant_id, account_id, assignment_epoch, id)
  WHERE revoked_at IS NULL;
CREATE INDEX cargo_assignments_shipment
  ON cargo_shipment_assignments (tenant_id, shipment_id, id);
