-- ============================================================================
-- ZEFIRELLE — Database-per-Service Isolation Bootstrap (PostgreSQL 16+)
-- Strictly enforces Rule 6 & Rule 8:
--   * Each microservice owns its dedicated database and dedicated DB user.
--   * No service has permissions to query or join another service's database.
--   * Includes Transactional Outbox & Idempotent Inbox tables per service.
-- ============================================================================

-- 1. Dedicated Least-Privilege Service Users
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'svc_auth') THEN
    CREATE ROLE svc_auth LOGIN PASSWORD 'svc_auth_local_pwd';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'svc_user') THEN
    CREATE ROLE svc_user LOGIN PASSWORD 'svc_user_local_pwd';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'svc_course') THEN
    CREATE ROLE svc_course LOGIN PASSWORD 'svc_course_local_pwd';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'svc_learning') THEN
    CREATE ROLE svc_learning LOGIN PASSWORD 'svc_learning_local_pwd';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'svc_order') THEN
    CREATE ROLE svc_order LOGIN PASSWORD 'svc_order_local_pwd';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'svc_payment') THEN
    CREATE ROLE svc_payment LOGIN PASSWORD 'svc_payment_local_pwd';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'svc_enrollment') THEN
    CREATE ROLE svc_enrollment LOGIN PASSWORD 'svc_enrollment_local_pwd';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'svc_video') THEN
    CREATE ROLE svc_video LOGIN PASSWORD 'svc_video_local_pwd';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'svc_media') THEN
    CREATE ROLE svc_media LOGIN PASSWORD 'svc_media_local_pwd';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'svc_notification') THEN
    CREATE ROLE svc_notification LOGIN PASSWORD 'svc_notification_local_pwd';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'svc_admin') THEN
    CREATE ROLE svc_admin LOGIN PASSWORD 'svc_admin_local_pwd';
  END IF;
END
$$;

-- 2. Isolated Schemas with Strict Ownership inside the Cluster
CREATE SCHEMA IF NOT EXISTS auth_db AUTHORIZATION svc_auth;
CREATE SCHEMA IF NOT EXISTS user_db AUTHORIZATION svc_user;
CREATE SCHEMA IF NOT EXISTS course_db AUTHORIZATION svc_course;
CREATE SCHEMA IF NOT EXISTS learning_db AUTHORIZATION svc_learning;
CREATE SCHEMA IF NOT EXISTS order_db AUTHORIZATION svc_order;
CREATE SCHEMA IF NOT EXISTS payment_db AUTHORIZATION svc_payment;
CREATE SCHEMA IF NOT EXISTS enrollment_db AUTHORIZATION svc_enrollment;
CREATE SCHEMA IF NOT EXISTS video_db AUTHORIZATION svc_video;
CREATE SCHEMA IF NOT EXISTS media_db AUTHORIZATION svc_media;
CREATE SCHEMA IF NOT EXISTS notification_db AUTHORIZATION svc_notification;
CREATE SCHEMA IF NOT EXISTS admin_db AUTHORIZATION svc_admin;

-- Revoke public cross-schema visibility
REVOKE ALL ON SCHEMA auth_db FROM PUBLIC;
REVOKE ALL ON SCHEMA user_db FROM PUBLIC;
REVOKE ALL ON SCHEMA course_db FROM PUBLIC;
REVOKE ALL ON SCHEMA learning_db FROM PUBLIC;
REVOKE ALL ON SCHEMA order_db FROM PUBLIC;
REVOKE ALL ON SCHEMA payment_db FROM PUBLIC;
REVOKE ALL ON SCHEMA enrollment_db FROM PUBLIC;
REVOKE ALL ON SCHEMA video_db FROM PUBLIC;
REVOKE ALL ON SCHEMA media_db FROM PUBLIC;
REVOKE ALL ON SCHEMA notification_db FROM PUBLIC;
REVOKE ALL ON SCHEMA admin_db FROM PUBLIC;

-- 3. Auth Service Tables (auth_db)
CREATE TABLE IF NOT EXISTS auth_db.credentials (
  user_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email_normalized TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role_code TEXT NOT NULL DEFAULT 'student' CHECK (role_code IN ('student', 'teacher', 'moderator', 'manager', 'admin', 'superadmin')),
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  totp_secret_enc BYTEA,
  totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_db.sessions (
  session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth_db.credentials(user_id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  csrf_token_hash TEXT NOT NULL,
  user_agent TEXT,
  ip_address INET,
  mfa_verified BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. User Service Tables (user_db)
CREATE TABLE IF NOT EXISTS user_db.profiles (
  user_id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 120),
  phone TEXT DEFAULT '',
  city TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  marketing_consent BOOLEAN NOT NULL DEFAULT FALSE,
  privacy_consent_version TEXT NOT NULL DEFAULT '1.0',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_db.legal_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES user_db.profiles(user_id) ON DELETE CASCADE,
  document_slug TEXT NOT NULL,
  document_version TEXT NOT NULL,
  ip_address INET,
  user_agent TEXT,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Course Service Tables (course_db)
CREATE TABLE IF NOT EXISTS course_db.courses (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL,
  description TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_title TEXT NOT NULL DEFAULT '',
  cover_image TEXT NOT NULL,
  price_kopecks BIGINT NOT NULL CHECK (price_kopecks >= 0),
  old_price_kopecks BIGINT DEFAULT 0,
  access_duration_days INTEGER NOT NULL DEFAULT 365,
  level TEXT NOT NULL CHECK (level IN ('beginner', 'intermediate', 'master')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  position INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS course_db.modules (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES course_db.courses(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS course_db.lessons (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES course_db.courses(id) ON DELETE CASCADE,
  module_id TEXT NOT NULL REFERENCES course_db.modules(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  duration_minutes INTEGER NOT NULL DEFAULT 20,
  position INTEGER NOT NULL DEFAULT 1,
  is_free_preview BOOLEAN NOT NULL DEFAULT FALSE,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  video_asset_id TEXT NOT NULL DEFAULT '',
  recipe_notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Learning Service Tables (learning_db)
CREATE TABLE IF NOT EXISTS learning_db.lesson_progress (
  user_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  last_position_seconds INTEGER NOT NULL DEFAULT 0 CHECK (last_position_seconds >= 0),
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lesson_id)
);
CREATE INDEX IF NOT EXISTS idx_learning_user_course ON learning_db.lesson_progress(user_id, course_id);

-- 7. Order Service Tables + Transactional Outbox (order_db)
CREATE TABLE IF NOT EXISTS order_db.orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  course_id TEXT NOT NULL,
  course_title_snapshot TEXT NOT NULL,
  base_price_kopecks BIGINT NOT NULL CHECK (base_price_kopecks >= 0),
  discount_kopecks BIGINT NOT NULL DEFAULT 0 CHECK (discount_kopecks >= 0),
  final_amount_kopecks BIGINT NOT NULL CHECK (final_amount_kopecks = base_price_kopecks - discount_kopecks),
  promo_code TEXT,
  provider TEXT NOT NULL CHECK (provider IN ('yookassa', 'tbank')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'refunded', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS order_db.outbox_events (
  event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  routing_key TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'dead_letter')),
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);

-- 8. Payment Service Tables + Transactional Outbox (payment_db)
CREATE TABLE IF NOT EXISTS payment_db.transactions (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL CHECK (provider IN ('yookassa', 'tbank')),
  provider_payment_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  amount_kopecks BIGINT NOT NULL CHECK (amount_kopecks >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'RUB',
  status TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'canceled', 'refunded')),
  webhook_verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payment_db.processed_webhooks (
  event_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  order_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payment_db.outbox_events (
  event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  routing_key TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'dead_letter')),
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);

-- 9. Enrollment Service Tables + Idempotent Inbox (enrollment_db)
CREATE TABLE IF NOT EXISTS enrollment_db.enrollments (
  id TEXT PRIMARY KEY, -- Deterministic: userId_courseId
  user_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  course_id TEXT NOT NULL,
  course_title TEXT NOT NULL,
  order_id TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired')),
  granted_by TEXT NOT NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, course_id)
);

CREATE TABLE IF NOT EXISTS enrollment_db.inbox_events (
  event_id TEXT PRIMARY KEY,
  routing_key TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 10. Video Service Tables (video_db)
CREATE TABLE IF NOT EXISTS video_db.assets (
  asset_id TEXT PRIMARY KEY,
  lesson_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'kinescope',
  title TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('pending', 'processing', 'ready', 'error')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 11. Media Service Tables (media_db)
CREATE TABLE IF NOT EXISTS media_db.files (
  file_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_key TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 26214400),
  sha256_checksum TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,
  is_private BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 12. Notification Service Tables + Idempotent Inbox (notification_db)
CREATE TABLE IF NOT EXISTS notification_db.notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_email TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('access', 'payment', 'security', 'academy')),
  channel TEXT NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app', 'email', 'both')),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notification_db.inbox_events (
  event_id TEXT PRIMARY KEY,
  routing_key TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 13. Admin Service Immutable Audit Log (admin_db)
CREATE TABLE IF NOT EXISTS admin_db.audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  details TEXT NOT NULL,
  request_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
