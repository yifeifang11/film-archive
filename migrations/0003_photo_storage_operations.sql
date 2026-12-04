CREATE TABLE photo_storage_operations (
    photo_id TEXT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
    target TEXT NOT NULL CHECK (target IN ('public', 'private', 'delete')),
    prior_status TEXT NOT NULL,
    lease TEXT,
    leased_until INTEGER NOT NULL DEFAULT 0
);
