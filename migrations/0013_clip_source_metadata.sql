-- Retain the reported camera even when no catalog entry matches.
ALTER TABLE clips ADD COLUMN source_make TEXT;
ALTER TABLE clips ADD COLUMN source_model TEXT;
ALTER TABLE clips ADD COLUMN source_has_audio INTEGER CHECK (source_has_audio IN (0, 1));
