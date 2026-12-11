CREATE TABLE clips (
    id TEXT PRIMARY KEY NOT NULL,
    camera_id TEXT REFERENCES cameras(id) ON DELETE RESTRICT,
    description TEXT,
    source_checksum TEXT NOT NULL CHECK (length(source_checksum) = 64 AND source_checksum NOT GLOB '*[^0-9a-f]*'),
    source_filename TEXT NOT NULL CHECK (length(source_filename) > 0 AND instr(source_filename, '/') = 0 AND instr(source_filename, char(92)) = 0),
    source_duration_ms INTEGER NOT NULL CHECK (source_duration_ms >= 7000),
    selection_start_frame INTEGER NOT NULL CHECK (selection_start_frame >= 0),
    duration_ms INTEGER NOT NULL DEFAULT 7000 CHECK (duration_ms = 7000),
    source_recorded_at TEXT,
    source_timezone TEXT,
    timestamp_provenance TEXT NOT NULL,
    estimated_captured_at TEXT,
    captured_date TEXT CHECK (length(captured_date) = 10 AND date(captured_date, '+0 days') IS captured_date),
    captured_time TEXT CHECK (length(captured_time) = 8 AND captured_time < '24:00:00' AND time(captured_time) IS captured_time),
    capture_date_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (capture_date_confirmed IN (0,1)),
    source_width INTEGER NOT NULL CHECK (source_width > 0),
    source_height INTEGER NOT NULL CHECK (source_height > 0),
    source_fps_num INTEGER NOT NULL CHECK (source_fps_num > 0),
    source_fps_den INTEGER NOT NULL CHECK (source_fps_den > 0),
    width INTEGER CHECK (width BETWEEN 1 AND source_width),
    height INTEGER CHECK (height BETWEEN 1 AND source_height),
    fps_num INTEGER CHECK (fps_num > 0),
    fps_den INTEGER CHECK (fps_den > 0),
    has_audio INTEGER CHECK (has_audio IN (0,1)),
    encoding_version TEXT CHECK (length(trim(encoding_version)) > 0),
    full_key TEXT UNIQUE CHECK (length(full_key) > 0),
    preview_key TEXT UNIQUE CHECK (length(preview_key) > 0),
    poster_key TEXT UNIQUE CHECK (length(poster_key) > 0),
    full_bytes INTEGER CHECK (full_bytes > 0),
    preview_bytes INTEGER CHECK (preview_bytes > 0),
    poster_bytes INTEGER CHECK (poster_bytes > 0),
    full_checksum TEXT CHECK (length(full_checksum) = 64 AND full_checksum NOT GLOB '*[^0-9a-f]*'),
    preview_checksum TEXT CHECK (length(preview_checksum) = 64 AND preview_checksum NOT GLOB '*[^0-9a-f]*'),
    poster_checksum TEXT CHECK (length(poster_checksum) = 64 AND poster_checksum NOT GLOB '*[^0-9a-f]*'),
    poster_timestamp_ms INTEGER CHECK (poster_timestamp_ms >= 0 AND poster_timestamp_ms < duration_ms),
    verified_at TEXT CHECK (length(trim(verified_at)) > 0),
    visibility TEXT NOT NULL CHECK (visibility IN ('public','private')),
    status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','draft','published','archived','failed')),
    uploaded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    published_at TEXT,
    sort_time TEXT GENERATED ALWAYS AS (coalesce(captured_time,'')) VIRTUAL,
    UNIQUE (source_checksum, selection_start_frame, duration_ms),
    CHECK (selection_start_frame * 1000 * source_fps_den <= (source_duration_ms - duration_ms) * source_fps_num),
    CHECK (capture_date_confirmed = 0 OR captured_date IS NOT NULL),
    CHECK (status <> 'published' OR (capture_date_confirmed = 1 AND published_at IS NOT NULL AND length(trim(published_at)) > 0)),
    CHECK (status NOT IN ('draft','published') OR (
        verified_at IS NOT NULL AND encoding_version IS NOT NULL AND poster_timestamp_ms IS NOT NULL
        AND width IS NOT NULL AND height IS NOT NULL AND fps_num IS NOT NULL AND fps_den IS NOT NULL AND has_audio IS NOT NULL
        AND full_key IS NOT NULL AND preview_key IS NOT NULL AND poster_key IS NOT NULL
        AND full_bytes IS NOT NULL AND preview_bytes IS NOT NULL AND poster_bytes IS NOT NULL
        AND full_checksum IS NOT NULL AND preview_checksum IS NOT NULL AND poster_checksum IS NOT NULL
    ))
) STRICT;

CREATE INDEX clips_public_idx ON clips(status, visibility, captured_date DESC, sort_time DESC, id DESC);
CREATE INDEX clips_friend_idx ON clips(status, captured_date DESC, sort_time DESC, id DESC);
CREATE INDEX clips_camera_idx ON clips(camera_id, captured_date);
CREATE INDEX clips_inbox_idx ON clips(status, uploaded_at DESC, id DESC);

CREATE TABLE clip_people (
    clip_id TEXT NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    PRIMARY KEY (clip_id, person_id)
) WITHOUT ROWID;
CREATE INDEX clip_people_person_idx ON clip_people(person_id, clip_id);
