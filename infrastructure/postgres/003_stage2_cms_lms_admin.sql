-- ============================================================================
-- ZEFIRELLE — STAGE 2 MIGRATION: STUDENT CABINET, CMS, VIDEO EDITOR,
-- MEDIA LIBRARY, PROMO CODES, SUPPORT TICKETS & EVENT-DRIVEN ANALYTICS
-- ============================================================================

BEGIN;

-- 1. Extend courses table with gallery, sequential progression, duration label, and soft-delete
ALTER TABLE IF EXISTS courses
  ADD COLUMN IF NOT EXISTS photo_gallery JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS duration_label VARCHAR(120) NOT NULL DEFAULT '6 недель · в своём темпе',
  ADD COLUMN IF NOT EXISTS sequential_progression BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

-- 2. Course Information Blocks (8 standard block types + custom blocks)
CREATE TABLE IF NOT EXISTS course_info_blocks (
  id VARCHAR(128) PRIMARY KEY,
  course_id VARCHAR(128) NOT NULL,
  block_type VARCHAR(64) NOT NULL CHECK (
    block_type IN (
      'program',
      'outcomes',
      'requirements',
      'inventory',
      'audience',
      'format',
      'access_duration',
      'faq',
      'custom'
    )
  ),
  title VARCHAR(240) NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  position INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_course_info_blocks_course_pos
  ON course_info_blocks (course_id, position ASC);

-- 3. Extend lessons table with lesson type, direct video URL, sequential lock, and soft-delete
ALTER TABLE IF EXISTS lessons
  ADD COLUMN IF NOT EXISTS lesson_type VARCHAR(32) NOT NULL DEFAULT 'video'
    CHECK (lesson_type IN ('video', 'text', 'pdf', 'image')),
  ADD COLUMN IF NOT EXISTS video_url TEXT NULL,
  ADD COLUMN IF NOT EXISTS lock_until_previous_completed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

-- 4. Video Editor Markers, Chapters & Timed Overlay Tips
CREATE TABLE IF NOT EXISTS video_editor_markers (
  id VARCHAR(128) PRIMARY KEY,
  video_id VARCHAR(160) NOT NULL,
  course_id VARCHAR(128) NOT NULL,
  lesson_id VARCHAR(128) NOT NULL,
  kind VARCHAR(32) NOT NULL DEFAULT 'chapter'
    CHECK (kind IN ('chapter', 'marker', 'overlay_tip')),
  start_time_sec NUMERIC(10, 2) NOT NULL CHECK (start_time_sec >= 0),
  end_time_sec NUMERIC(10, 2) NOT NULL CHECK (end_time_sec >= start_time_sec),
  overlay_appear_sec NUMERIC(10, 2) NULL,
  overlay_disappear_sec NUMERIC(10, 2) NULL,
  title VARCHAR(240) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  position INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_video_markers_lesson_pos
  ON video_editor_markers (lesson_id, position ASC, start_time_sec ASC);

-- 5. Shared Media Library Assets & Course Usage Tracking
CREATE TABLE IF NOT EXISTS media_library_assets (
  id VARCHAR(128) PRIMARY KEY,
  title VARCHAR(240) NOT NULL,
  category VARCHAR(32) NOT NULL
    CHECK (category IN ('video', 'image', 'cover', 'pdf', 'other')),
  url TEXT NOT NULL,
  storage_key VARCHAR(512) NOT NULL UNIQUE,
  mime_type VARCHAR(128) NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  uploaded_by VARCHAR(128) NOT NULL,
  deleted_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS media_asset_course_usages (
  asset_id VARCHAR(128) NOT NULL REFERENCES media_library_assets(id) ON DELETE CASCADE,
  course_id VARCHAR(128) NOT NULL,
  usage_context VARCHAR(64) NOT NULL DEFAULT 'lesson',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (asset_id, course_id, usage_context)
);

-- 6. Extend promo_codes with course bindings and expiration timestamp
ALTER TABLE IF EXISTS promo_codes
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS applicable_course_ids JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 7. Support Tickets & Conversation Messages
CREATE TABLE IF NOT EXISTS support_tickets (
  id VARCHAR(128) PRIMARY KEY,
  user_id VARCHAR(128) NOT NULL,
  user_email VARCHAR(254) NOT NULL,
  user_name VARCHAR(160) NOT NULL,
  subject VARCHAR(240) NOT NULL,
  category VARCHAR(64) NOT NULL DEFAULT 'general',
  status VARCHAR(32) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'answered', 'closed')),
  course_id VARCHAR(128) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS support_messages (
  id VARCHAR(128) PRIMARY KEY,
  ticket_id VARCHAR(128) NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_id VARCHAR(128) NOT NULL,
  sender_name VARCHAR(160) NOT NULL,
  sender_role VARCHAR(32) NOT NULL CHECK (sender_role IN ('student', 'admin')),
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user
  ON support_tickets (user_id, updated_at DESC);

-- 8. Real Event-Driven Video & Learning Telemetry
CREATE TABLE IF NOT EXISTS video_analytics_events (
  id VARCHAR(128) PRIMARY KEY,
  user_id VARCHAR(128) NOT NULL,
  course_id VARCHAR(128) NOT NULL,
  lesson_id VARCHAR(128) NOT NULL,
  video_id VARCHAR(160) NOT NULL,
  event_type VARCHAR(32) NOT NULL
    CHECK (event_type IN ('view_start', 'segment_replay', 'drop_off', 'lesson_complete', 'marker_click')),
  marker_id VARCHAR(128) NULL,
  position_sec NUMERIC(10, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_video_analytics_course_lesson
  ON video_analytics_events (course_id, lesson_id, event_type);

-- 9. Soft-Delete Trash Store for Safe Content Recovery
CREATE TABLE IF NOT EXISTS deleted_items_trash (
  id VARCHAR(128) PRIMARY KEY,
  entity_type VARCHAR(32) NOT NULL
    CHECK (entity_type IN ('course', 'module', 'lesson', 'media')),
  entity_id VARCHAR(128) NOT NULL,
  title VARCHAR(240) NOT NULL,
  deleted_by VARCHAR(128) NOT NULL,
  snapshot_payload JSONB NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
