ALTER TABLE photos RENAME COLUMN frame_number TO legacy_frame_number;
ALTER TABLE photos ADD COLUMN frame_number TEXT;
UPDATE photos SET frame_number = CAST(legacy_frame_number AS TEXT);
ALTER TABLE photos DROP COLUMN legacy_frame_number;
