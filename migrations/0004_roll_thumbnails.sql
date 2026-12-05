ALTER TABLE photos ADD COLUMN roll_thumbnail INTEGER NOT NULL DEFAULT 0
    CHECK (roll_thumbnail IN (0, 1));
