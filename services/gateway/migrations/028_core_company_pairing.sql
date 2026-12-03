CREATE TABLE core_company_invitations (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES telemetry_tenants(id),
  secret_hash text NOT NULL UNIQUE,
  origin text NOT NULL,
  key_sha256 text,
  label text,
  state text NOT NULL CHECK (state IN ('open','pending','approved','claimed','rejected','cancelled','revoked')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '5 minutes',
  session_hash text,
  revoked_at timestamptz,
  session_expires_at timestamptz
);
CREATE INDEX core_company_invitation_tenant ON core_company_invitations(tenant_id,created_at DESC);
CREATE UNIQUE INDEX core_company_active_grant ON core_company_invitations(tenant_id,origin,key_sha256)
  WHERE state='claimed';
CREATE TABLE core_company_pairing_audit (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invitation_id uuid NOT NULL REFERENCES core_company_invitations(id),
  action text NOT NULL,
  account_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
