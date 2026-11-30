-- Migration number: 0001 	 2026-11-30T16:46:46.442Z
CREATE TABLE cameras (
    id TEXT PRIMARY KEY NOT NULL,
    manufacturer TEXT NOT NULL,
    model TEXT NOT NULL,
    description TEXT
);

CREATE TABLE film_stocks (
    id TEXT PRIMARY KEY NOT NULL,
    manufacturer TEXT NOT NULL,
    name TEXT NOT NULL,
    iso INTEGER NOT NULL CHECK (iso > 0),
    format TEXT NOT NULL,
    type TEXT NOT NULL
);

CREATE TABLE rolls (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    camera_id TEXT NOT NULL REFERENCES cameras (id),
    film_stock_id TEXT NOT NULL REFERENCES film_stocks (id),
    date_loaded TEXT,
    date_finished TEXT,
    description TEXT
);

CREATE TABLE photos (
    id TEXT PRIMARY KEY NOT NULL,
    roll_id TEXT REFERENCES rolls (id) ON DELETE SET NULL,
    title TEXT,
    description TEXT,
    frame_number INTEGER,
    date_taken TEXT,
    uploaded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    published_at TEXT,
    width INTEGER CHECK (width > 0),
    height INTEGER CHECK (height > 0),
    checksum TEXT NOT NULL UNIQUE,
    small_key TEXT,
    medium_key TEXT,
    large_key TEXT,
    visibility TEXT NOT NULL CHECK (visibility IN ('public', 'private')),
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('processing', 'draft', 'published', 'archived', 'failed')),
    CHECK (
        status <> 'published' OR (
            published_at IS NOT NULL
            AND width IS NOT NULL
            AND height IS NOT NULL
            AND small_key IS NOT NULL
            AND medium_key IS NOT NULL
            AND large_key IS NOT NULL
        )
    )
);

CREATE TABLE photo_colors (
    id INTEGER PRIMARY KEY,
    photo_id TEXT NOT NULL REFERENCES photos (id) ON DELETE CASCADE,
    hex TEXT NOT NULL CHECK (hex GLOB '#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]'),
    proportion REAL NOT NULL CHECK (proportion BETWEEN 0 AND 1),
    rank INTEGER NOT NULL CHECK (rank >= 0),
    lab_l REAL NOT NULL,
    lab_a REAL NOT NULL,
    lab_b REAL NOT NULL,
    UNIQUE (photo_id, rank)
);

CREATE INDEX rolls_camera_id_idx ON rolls (camera_id);
CREATE INDEX rolls_film_stock_id_idx ON rolls (film_stock_id);
CREATE INDEX photos_roll_id_idx ON photos (roll_id);

-- Use the photo ID to break ties when paginating by capture date.
CREATE INDEX photos_status_visibility_date_idx ON photos (status, visibility, date_taken, id);
CREATE INDEX photos_status_date_idx ON photos (status, date_taken, id);
