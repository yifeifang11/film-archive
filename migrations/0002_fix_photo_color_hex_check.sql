-- D1 limits the length of GLOB patterns. Check the prefix and digit count separately.
CREATE TABLE photo_colors_new (
    id INTEGER PRIMARY KEY,
    photo_id TEXT NOT NULL REFERENCES photos (id) ON DELETE CASCADE,
    hex TEXT NOT NULL CHECK (
        length(hex) = 7 AND substr(hex, 1, 1) = '#'
        AND substr(hex, 2) NOT GLOB '*[^0-9A-Fa-f]*'
    ),
    proportion REAL NOT NULL CHECK (proportion BETWEEN 0 AND 1),
    rank INTEGER NOT NULL CHECK (rank >= 0),
    lab_l REAL NOT NULL,
    lab_a REAL NOT NULL,
    lab_b REAL NOT NULL,
    UNIQUE (photo_id, rank)
);

INSERT INTO photo_colors_new (id, photo_id, hex, proportion, rank, lab_l, lab_a, lab_b)
SELECT id, photo_id, hex, proportion, rank, lab_l, lab_a, lab_b FROM photo_colors;

DROP TABLE photo_colors;
ALTER TABLE photo_colors_new RENAME TO photo_colors;
