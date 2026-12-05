-- ============================================================================
-- ZEFIRELLE — Zephyr Art | Production PostgreSQL Schema (Migration 002)
-- Stage 1: Complete Authentication, Multi-Provider Identity Linking,
--          Phone OTP, Single-Use Email/Password Tokens, OAuth PKCE State,
--          Device Session Rotation, Login History & Anti-IDOR RLS
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Extend Users Table for Phone Normalization & Security Lockout
-- ----------------------------------------------------------------------------
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS phone_normalized TEXT,
  ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS city TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone_normalized_unique
  ON users(phone_normalized)
  WHERE phone_normalized IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. Linked Identities (Phone, Email, Google OIDC, Yandex ID)
--    Prevents unauthorized auto-merge on unverified emails (Account Takeover protection)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_identities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('email', 'phone', 'google', 'yandex')),
  provider_subject TEXT NOT NULL, -- Normalized email, E.164 phone, Google `sub`, or Yandex `id`
  provider_email TEXT,
  provider_email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_subject),
  UNIQUE (user_id, provider)
);
CREATE INDEX IF NOT EXISTS idx_user_identities_user_id ON user_identities(user_id);

-- ----------------------------------------------------------------------------
-- 3. Phone OTP Verification Challenges (Single-Use, Attempt-Limited, Time-Bound)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS auth_phone_otp_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_normalized TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('register', 'login', 'link_phone', 'reset_password')),
  code_hash TEXT NOT NULL, -- SHA-256 / Argon2id hash of OTP code (never plaintext)
  attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts SMALLINT NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
  locked_until TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  requested_ip INET,
  target_user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_phone_otp_lookup ON auth_phone_otp_challenges(phone_normalized, purpose, created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. Single-Use Email Verification & Password Reset Tokens
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS auth_one_time_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_type TEXT NOT NULL CHECK (token_type IN ('email_verify', 'password_reset', 'link_email')),
  token_sha256 TEXT NOT NULL UNIQUE, -- High-entropy token stored strictly as SHA-256 digest
  target_email TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  requested_ip INET,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_one_time_tokens_user ON auth_one_time_tokens(user_id, token_type);

-- ----------------------------------------------------------------------------
-- 5. OAuth 2.0 / OIDC State, Nonce & PKCE Verifier Store (Google & Yandex ID)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS auth_oauth_states (
  state_hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('google', 'yandex')),
  nonce TEXT NOT NULL,
  pkce_code_verifier TEXT NOT NULL,
  intent TEXT NOT NULL CHECK (intent IN ('login', 'link')),
  link_user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 6. Server-Side Sessions Enhancement (CSRF, Device Info, Rotation & Revocation)
-- ----------------------------------------------------------------------------
ALTER TABLE user_sessions
  ADD COLUMN IF NOT EXISTS csrf_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS device_label TEXT NOT NULL DEFAULT 'Web Browser',
  ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS rotated_from_session_id UUID REFERENCES user_sessions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS revoke_reason TEXT;

-- ----------------------------------------------------------------------------
-- 7. User Login History (Device & Security Audit Trail)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_login_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id UUID REFERENCES user_sessions(id) ON DELETE SET NULL,
  auth_method TEXT NOT NULL CHECK (auth_method IN ('email', 'phone', 'google', 'yandex', 'totp_2fa')),
  ip_address_masked TEXT NOT NULL,
  user_agent TEXT NOT NULL,
  device_label TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failed_credentials', 'locked_out', 'mfa_required', 'mfa_failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_login_history_user ON user_login_history(user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 8. Row-Level Security (RLS) on Identity, Session & Login History Tables
-- ----------------------------------------------------------------------------
ALTER TABLE user_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_login_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY user_identities_owner_only ON user_identities
  USING (user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::uuid);

CREATE POLICY user_sessions_owner_only ON user_sessions
  USING (user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::uuid);

CREATE POLICY user_login_history_owner_only ON user_login_history
  USING (user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::uuid);

COMMIT;
