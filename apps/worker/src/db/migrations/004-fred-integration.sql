-- File: apps/worker/src/db/migrations/004-fred-integration.sql
-- Run as neondb_owner via NEON SQL editor. Safe to re-run (IF NOT EXISTS guards).
-- DO NOT run via DATABASE_URL (pharmiq_app has no DDL rights).
--
-- REVISION (quick 261216-jil): base_url is now nullable with no default (audit-only; requests
--   always use the env FRED_API_BASE_URL); status default is 'disconnected'; kek_version added;
--   the redundant fred_connections org_id index was removed (UNIQUE already indexes it); the
--   policy existence checks are schema-scoped. A database that applied the ORIGINAL file must
--   re-run the WHOLE file as neondb_owner in the NEON SQL editor — the CONVERGENCE block below
--   is idempotent and a no-op on a fresh install.
--
-- RLS NOTE: org_isolation below uses the SAME claim expression as schema.sql
--   (current_setting('request.jwt.claims', true)::json->>'org_id'), which matches
--   withOrgContext() in db/client.ts setting { org_id } under 'request.jwt.claims'.
--   Do not change this expression — a mismatch silently fails closed in production.
-- fred_sync_jobs is FORWARD-LOOKING: created now (single hand-applied migration) but
--   not consumed until Phase 21 (background sync). Locking the schema here avoids a
--   second manual NEON migration in Phase 21.

CREATE TABLE IF NOT EXISTS fred_connections (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id              TEXT        NOT NULL REFERENCES orgs(org_id) ON DELETE CASCADE UNIQUE,
  -- api_key_encrypted: the FULL AES-256-GCM output — ciphertext INCLUDING the GCM
  --   authentication tag (Web Crypto crypto.subtle.encrypt returns ciphertext+tag
  --   concatenated) — base64-encoded. Never store ciphertext-only; the tag is required
  --   for authenticated decryption.
  api_key_encrypted   TEXT        NOT NULL,
  api_key_iv          TEXT        NOT NULL,
  -- kek_version: identifies which KEK encrypted the row (enables KEK rotation). The ciphertext
  --   is also bound to org_id as AES-GCM additional authenticated data, so rows cannot be
  --   copied across orgs.
  kek_version         INTEGER     NOT NULL DEFAULT 1,
  -- base_url: audit only: FRED environment the key was validated against; written from env
  --   FRED_API_BASE_URL; never used as a request target.
  base_url            TEXT,
  selected_stores     TEXT[]      NOT NULL DEFAULT '{}',
  rou_months          INTEGER     NOT NULL DEFAULT 12,
  status              TEXT        NOT NULL DEFAULT 'disconnected'
                                  CHECK (status IN ('connected','failed','disconnected')),
  last_synced_at      TIMESTAMPTZ,
  connected_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fred_sync_jobs (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          TEXT        NOT NULL REFERENCES orgs(org_id) ON DELETE CASCADE,
  status          TEXT        NOT NULL DEFAULT 'pending'
                              CHECK (status IN ('pending','running','done','error')),
  stores_total    INTEGER     NOT NULL DEFAULT 0,
  stores_done     INTEGER     NOT NULL DEFAULT 0,
  store_ids       TEXT[]      NOT NULL DEFAULT '{}',
  current_store   TEXT,
  rou_months      INTEGER     NOT NULL DEFAULT 12,
  error_message   TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_fred_sync_jobs_org   ON fred_sync_jobs(org_id);
CREATE INDEX IF NOT EXISTS idx_fred_sync_jobs_active
  ON fred_sync_jobs(org_id, status, created_at DESC);

-- CONVERGENCE (for databases that applied the original 004). Each statement is a no-op on a
-- fresh install, so the whole file stays safe to re-run.
ALTER TABLE fred_connections ALTER COLUMN base_url DROP NOT NULL;
ALTER TABLE fred_connections ALTER COLUMN base_url DROP DEFAULT;
ALTER TABLE fred_connections ALTER COLUMN status SET DEFAULT 'disconnected';
ALTER TABLE fred_connections ADD COLUMN IF NOT EXISTS kek_version INTEGER NOT NULL DEFAULT 1;
DROP INDEX IF EXISTS idx_fred_connections_org;

ALTER TABLE fred_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE fred_connections FORCE ROW LEVEL SECURITY;
ALTER TABLE fred_sync_jobs   ENABLE ROW LEVEL SECURITY;
ALTER TABLE fred_sync_jobs   FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_policies
                 WHERE policyname = 'org_isolation' AND tablename = 'fred_connections'
                   AND schemaname = current_schema()) THEN
    CREATE POLICY org_isolation ON fred_connections FOR ALL
      USING (org_id = (current_setting('request.jwt.claims', true)::json->>'org_id'));
  END IF;
  IF NOT EXISTS (SELECT FROM pg_policies
                 WHERE policyname = 'org_isolation' AND tablename = 'fred_sync_jobs'
                   AND schemaname = current_schema()) THEN
    CREATE POLICY org_isolation ON fred_sync_jobs FOR ALL
      USING (org_id = (current_setting('request.jwt.claims', true)::json->>'org_id'));
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON fred_connections TO pharmiq_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON fred_sync_jobs   TO pharmiq_app;
