ALTER TABLE core_company_invitations
  ADD COLUMN approved_account_id uuid REFERENCES customer_accounts(id) ON DELETE SET NULL,
  ADD COLUMN approval_membership_epoch uuid;

-- Earlier grants authorized summaries only and have no owner attribution.
-- Require a fresh QR before enabling logistics writes.
WITH retired AS (
  UPDATE core_company_invitations SET
    state=CASE WHEN state='claimed' THEN 'revoked' ELSE 'cancelled' END,
    revoked_at=CASE WHEN state='claimed' THEN clock_timestamp() END,
    session_hash=NULL, session_expires_at=NULL
  WHERE state IN ('open','pending','approved','claimed')
  RETURNING id,state
)
INSERT INTO core_company_pairing_audit(invitation_id,action)
SELECT id,state FROM retired;
