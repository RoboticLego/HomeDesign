-- Uploads (floorplans, shop photos, note attachments, voice notes),
-- the retailer–designer notes thread, and Google sign-in.

CREATE TABLE files (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shop_id        uuid REFERENCES shops(id) ON DELETE CASCADE,
  brief_id       uuid REFERENCES briefs(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('floorplan', 'photo', 'attachment', 'voice')),
  storage_key    text NOT NULL UNIQUE,
  content_type   text NOT NULL,
  size_bytes     integer NOT NULL,
  original_name  text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON files (shop_id, kind);
CREATE INDEX ON files (brief_id);

-- One private thread per (brief, designer): the retailer talks to each designer separately.
CREATE TABLE notes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brief_id           uuid NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  designer_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body               text NOT NULL DEFAULT '',
  file_id            uuid REFERENCES files(id) ON DELETE SET NULL,   -- image/PDF attachment
  audio_file_id      uuid REFERENCES files(id) ON DELETE SET NULL,   -- voice note
  audio_seconds      numeric(6,1),
  transcript         text,
  transcript_status  text CHECK (transcript_status IN ('pending', 'processing', 'done', 'failed')),
  transcript_error   text,
  transcript_attempts integer NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (body <> '' OR file_id IS NOT NULL OR audio_file_id IS NOT NULL)
);
CREATE INDEX ON notes (brief_id, designer_id, created_at);
CREATE INDEX notes_transcript_queue ON notes (created_at) WHERE transcript_status IN ('pending', 'processing');

CREATE TABLE note_reads (
  brief_id      uuid NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  designer_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (brief_id, designer_id, user_id)
);

ALTER TABLE users ADD COLUMN google_sub text UNIQUE;
