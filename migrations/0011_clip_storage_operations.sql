-- Retain the row and clip until pending object and cache cleanup succeeds.
CREATE TABLE clip_storage_operations (
    clip_id TEXT PRIMARY KEY NOT NULL REFERENCES clips(id) ON DELETE RESTRICT,
    target TEXT NOT NULL CHECK (target IN ('public','private','delete','unpublish','archive','poster')),
    prior_status TEXT NOT NULL CHECK (prior_status IN ('draft','published','archived','failed')),
    prior_visibility TEXT NOT NULL CHECK (prior_visibility IN ('public','private')),
    phase TEXT NOT NULL DEFAULT 'reserved' CHECK (phase IN ('reserved','verified','switched','cleanup')),
    lease TEXT,
    leased_until INTEGER NOT NULL DEFAULT 0,
    old_keys TEXT NOT NULL CHECK (json_valid(old_keys)),
    new_keys TEXT CHECK (json_valid(new_keys) OR new_keys IS NULL),
    pending_cleanup TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(pending_cleanup)),
    pending_purge TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(pending_purge))
) STRICT;
