-- Dense, one-based slots for public trail sampling. IDs are unique within each kind.
CREATE TABLE trail_totals (
    kind TEXT PRIMARY KEY CHECK (kind IN ('photo', 'clip')),
    total INTEGER NOT NULL CHECK (total >= 0)
) WITHOUT ROWID;

CREATE TABLE trail_slots (
    kind TEXT NOT NULL REFERENCES trail_totals(kind),
    slot INTEGER NOT NULL CHECK (slot > 0),
    media_id TEXT NOT NULL,
    PRIMARY KEY (kind, slot),
    UNIQUE (kind, media_id)
) WITHOUT ROWID;

INSERT INTO trail_totals VALUES ('photo', 0), ('clip', 0);
INSERT INTO trail_slots
SELECT 'photo', row_number() OVER (ORDER BY id), id FROM photos
WHERE status='published' AND visibility='public'
UNION ALL
SELECT 'clip', row_number() OVER (ORDER BY id), id FROM clips
WHERE status='published' AND visibility='public';

UPDATE trail_totals SET total = (SELECT count(*) FROM trail_slots WHERE kind = trail_totals.kind);

CREATE TRIGGER trail_slot_add AFTER INSERT ON trail_slots
BEGIN
    UPDATE trail_totals SET total = total + 1 WHERE kind = NEW.kind;
END;

-- Move the last entry into a deleted slot, leaving no holes or need to renumber.
CREATE TRIGGER trail_slot_remove AFTER DELETE ON trail_slots
BEGIN
    UPDATE trail_slots SET slot = OLD.slot
    WHERE kind = OLD.kind AND slot = (SELECT total FROM trail_totals WHERE kind = OLD.kind);
    UPDATE trail_totals SET total = total - 1 WHERE kind = OLD.kind;
END;

CREATE TRIGGER trail_photo_insert AFTER INSERT ON photos
WHEN NEW.status='published' AND NEW.visibility='public'
BEGIN
    INSERT INTO trail_slots SELECT kind, total + 1, NEW.id FROM trail_totals WHERE kind='photo';
END;

CREATE TRIGGER trail_photo_delete AFTER DELETE ON photos
WHEN OLD.status='published' AND OLD.visibility='public'
BEGIN
    DELETE FROM trail_slots WHERE kind='photo' AND media_id=OLD.id;
END;

CREATE TRIGGER trail_photo_update AFTER UPDATE OF id, status, visibility ON photos
WHEN (OLD.id <> NEW.id OR OLD.status <> NEW.status OR OLD.visibility <> NEW.visibility)
    AND ((OLD.status='published' AND OLD.visibility='public')
      OR (NEW.status='published' AND NEW.visibility='public'))
BEGIN
    DELETE FROM trail_slots WHERE kind='photo' AND media_id=OLD.id;
    INSERT INTO trail_slots SELECT kind, total + 1, NEW.id FROM trail_totals
    WHERE kind='photo' AND NEW.status='published' AND NEW.visibility='public';
END;

CREATE TRIGGER trail_clip_insert AFTER INSERT ON clips
WHEN NEW.status='published' AND NEW.visibility='public'
BEGIN
    INSERT INTO trail_slots SELECT kind, total + 1, NEW.id FROM trail_totals WHERE kind='clip';
END;

CREATE TRIGGER trail_clip_delete AFTER DELETE ON clips
WHEN OLD.status='published' AND OLD.visibility='public'
BEGIN
    DELETE FROM trail_slots WHERE kind='clip' AND media_id=OLD.id;
END;

CREATE TRIGGER trail_clip_update AFTER UPDATE OF id, status, visibility ON clips
WHEN (OLD.id <> NEW.id OR OLD.status <> NEW.status OR OLD.visibility <> NEW.visibility)
    AND ((OLD.status='published' AND OLD.visibility='public')
      OR (NEW.status='published' AND NEW.visibility='public'))
BEGIN
    DELETE FROM trail_slots WHERE kind='clip' AND media_id=OLD.id;
    INSERT INTO trail_slots SELECT kind, total + 1, NEW.id FROM trail_totals
    WHERE kind='clip' AND NEW.status='published' AND NEW.visibility='public';
END;
