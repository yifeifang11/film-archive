ALTER TABLE photos ADD COLUMN frame_missing INTEGER
    GENERATED ALWAYS AS (frame_number IS NULL) VIRTUAL;

ALTER TABLE photos ADD COLUMN frame_value INTEGER
    GENERATED ALWAYS AS (
        CASE WHEN frame_number = 'X' THEN -1 ELSE COALESCE(CAST(frame_number AS INTEGER), 0) END
    ) VIRTUAL;

ALTER TABLE photos ADD COLUMN frame_padding INTEGER
    GENERATED ALWAYS AS (-COALESCE(length(frame_number), 0)) VIRTUAL;

CREATE INDEX photos_published_roll_frame_idx
    ON photos (roll_id, frame_missing, frame_value, frame_padding, id)
    WHERE status = 'published';
