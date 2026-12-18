-- Additive patch: MyloNex-owned email/password login stored in PostgreSQL (replaces Supabase Auth).
-- Apply as the database owner (not the runtime role) before deploying the API that uses it. Creates new tables only;
-- existing tables and rows are not modified. Safe to re-run.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- One login per application user. user_id is the existing "User".id (the old Supabase Auth id),
-- so roles, profiles and RFQs stay linked after the switch.
CREATE TABLE IF NOT EXISTS auth_credentials (
  user_id            TEXT PRIMARY KEY REFERENCES "User"(id) ON DELETE CASCADE,
  email              TEXT NOT NULL,
  password_hash      TEXT NOT NULL,           -- bcrypt ($2a$/$2b$); hashes copied from Supabase keep working
  email_confirmed_at TIMESTAMP(3),
  session_version    INTEGER NOT NULL DEFAULT 1, -- bump to sign the user out everywhere
  failed_attempts    INTEGER NOT NULL DEFAULT 0,
  locked_until       TIMESTAMP(3),
  created_at         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT auth_credentials_email_lowercase CHECK (email = lower(email))
);
CREATE UNIQUE INDEX IF NOT EXISTS auth_credentials_email_key ON auth_credentials (email);

-- Refresh tokens are stored only as SHA-256 hashes and rotated on every use.
CREATE TABLE IF NOT EXISTS auth_refresh_tokens (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES auth_credentials(user_id) ON DELETE CASCADE,
  token_hash      TEXT NOT NULL,
  session_version INTEGER NOT NULL,
  expires_at      TIMESTAMP(3) NOT NULL,
  revoked_at      TIMESTAMP(3),
  created_at      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS auth_refresh_tokens_token_hash_key ON auth_refresh_tokens (token_hash);
CREATE INDEX IF NOT EXISTS auth_refresh_tokens_user_id_idx ON auth_refresh_tokens (user_id);

-- The API connects as the restricted runtime role, which only has access to tables granted
-- to it explicitly. Run this patch as the database owner.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mylonex_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON auth_credentials, auth_refresh_tokens TO mylonex_app;
  END IF;
END $$;

COMMIT;
