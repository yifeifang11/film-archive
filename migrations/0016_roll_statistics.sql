-- Only the selected thumbnails need to be read from photos when listing rolls.
CREATE INDEX photos_roll_thumbnails_idx
    ON photos(roll_id, frame_missing, frame_value, frame_padding, id)
    WHERE status = 'published' AND roll_thumbnail = 1 AND roll_id IS NOT NULL;

ALTER TABLE rolls ADD COLUMN public_exposure_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rolls ADD COLUMN public_first_date TEXT;
ALTER TABLE rolls ADD COLUMN public_last_date TEXT;
ALTER TABLE rolls ADD COLUMN total_exposure_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rolls ADD COLUMN total_first_date TEXT;
ALTER TABLE rolls ADD COLUMN total_last_date TEXT;

-- The aggregate returns zero counts and null dates even after the last photo is removed.
UPDATE rolls SET
    (public_exposure_count, public_first_date, public_last_date,
     total_exposure_count, total_first_date, total_last_date) = (
        SELECT count(*) FILTER (WHERE visibility='public'),
            min(nullif(substr(date_taken,1,10),'')) FILTER (WHERE visibility='public'),
            max(nullif(substr(date_taken,1,10),'')) FILTER (WHERE visibility='public'),
            count(*), min(nullif(substr(date_taken,1,10),'')), max(nullif(substr(date_taken,1,10),''))
        FROM photos INDEXED BY photos_roll_id_idx WHERE roll_id=rolls.id AND status='published'
    );

CREATE TRIGGER roll_statistics_insert AFTER INSERT ON photos
WHEN NEW.status='published' AND NEW.roll_id IS NOT NULL
BEGIN
    UPDATE rolls SET
        (public_exposure_count, public_first_date, public_last_date,
         total_exposure_count, total_first_date, total_last_date) = (
            SELECT count(*) FILTER (WHERE visibility='public'),
                min(nullif(substr(date_taken,1,10),'')) FILTER (WHERE visibility='public'),
                max(nullif(substr(date_taken,1,10),'')) FILTER (WHERE visibility='public'),
                count(*), min(nullif(substr(date_taken,1,10),'')), max(nullif(substr(date_taken,1,10),''))
            FROM photos INDEXED BY photos_roll_id_idx WHERE roll_id=rolls.id AND status='published'
        )
    WHERE id=NEW.roll_id;
END;

CREATE TRIGGER roll_statistics_delete AFTER DELETE ON photos
WHEN OLD.status='published' AND OLD.roll_id IS NOT NULL
BEGIN
    UPDATE rolls SET
        (public_exposure_count, public_first_date, public_last_date,
         total_exposure_count, total_first_date, total_last_date) = (
            SELECT count(*) FILTER (WHERE visibility='public'),
                min(nullif(substr(date_taken,1,10),'')) FILTER (WHERE visibility='public'),
                max(nullif(substr(date_taken,1,10),'')) FILTER (WHERE visibility='public'),
                count(*), min(nullif(substr(date_taken,1,10),'')), max(nullif(substr(date_taken,1,10),''))
            FROM photos INDEXED BY photos_roll_id_idx WHERE roll_id=rolls.id AND status='published'
        )
    WHERE id=OLD.roll_id;
END;

CREATE TRIGGER roll_statistics_update AFTER UPDATE OF roll_id, status, visibility, date_taken ON photos
WHEN (OLD.status='published' OR NEW.status='published')
    AND (OLD.roll_id IS NOT NEW.roll_id OR OLD.status IS NOT NEW.status
        OR OLD.visibility IS NOT NEW.visibility OR OLD.date_taken IS NOT NEW.date_taken)
BEGIN
    UPDATE rolls SET
        (public_exposure_count, public_first_date, public_last_date,
         total_exposure_count, total_first_date, total_last_date) = (
            SELECT count(*) FILTER (WHERE visibility='public'),
                min(nullif(substr(date_taken,1,10),'')) FILTER (WHERE visibility='public'),
                max(nullif(substr(date_taken,1,10),'')) FILTER (WHERE visibility='public'),
                count(*), min(nullif(substr(date_taken,1,10),'')), max(nullif(substr(date_taken,1,10),''))
            FROM photos INDEXED BY photos_roll_id_idx WHERE roll_id=rolls.id AND status='published'
        )
    WHERE id IN (OLD.roll_id, NEW.roll_id);
END;
