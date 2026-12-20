-- Friends see every published clip. Public slots contain only public clips.
CREATE TABLE clip_months (
    friend INTEGER NOT NULL,
    month TEXT NOT NULL,
    total INTEGER NOT NULL,
    PRIMARY KEY (friend, month)
) WITHOUT ROWID;

CREATE TABLE clip_month_slots (
    friend INTEGER NOT NULL,
    month TEXT NOT NULL,
    slot INTEGER NOT NULL,
    clip_id TEXT NOT NULL,
    PRIMARY KEY (friend, month, slot),
    UNIQUE (clip_id, friend)
) WITHOUT ROWID;

CREATE VIEW clip_month_members AS
    SELECT 1 AS friend, substr(captured_date,1,7) AS month, id AS clip_id
    FROM clips WHERE status='published'
    UNION ALL
    SELECT 0, substr(captured_date,1,7), id
    FROM clips WHERE status='published' AND visibility='public';

INSERT INTO clip_month_slots
SELECT friend, month, row_number() OVER (PARTITION BY friend, month ORDER BY clip_id), clip_id
FROM clip_month_members;

INSERT INTO clip_months
SELECT friend, month, count(*) FROM clip_month_slots GROUP BY friend, month;

CREATE TRIGGER clip_month_add AFTER INSERT ON clip_month_slots
BEGIN
    INSERT INTO clip_months VALUES (NEW.friend, NEW.month, 1)
    ON CONFLICT(friend, month) DO UPDATE SET total=total+1;
END;

-- Fill the gap with the last slot so sampling never needs OFFSET or a recount.
CREATE TRIGGER clip_month_remove AFTER DELETE ON clip_month_slots
BEGIN
    UPDATE clip_month_slots SET slot=OLD.slot
    WHERE friend=OLD.friend AND month=OLD.month AND slot=(
        SELECT total FROM clip_months WHERE friend=OLD.friend AND month=OLD.month
    );
    UPDATE clip_months SET total=total-1 WHERE friend=OLD.friend AND month=OLD.month;
    DELETE FROM clip_months WHERE friend=OLD.friend AND month=OLD.month AND total=0;
END;

CREATE TRIGGER clip_month_insert AFTER INSERT ON clips WHEN NEW.status='published'
BEGIN
    INSERT INTO clip_month_slots
    SELECT friend, month, coalesce(total,0)+1, clip_id
    FROM clip_month_members LEFT JOIN clip_months USING (friend,month)
    WHERE clip_id=NEW.id;
END;

CREATE TRIGGER clip_month_delete AFTER DELETE ON clips WHEN OLD.status='published'
BEGIN
    DELETE FROM clip_month_slots WHERE clip_id=OLD.id;
END;

CREATE TRIGGER clip_month_update AFTER UPDATE OF id,status,visibility,captured_date ON clips
WHEN (OLD.status='published' OR NEW.status='published') AND (
    OLD.status<>NEW.status OR OLD.visibility<>NEW.visibility OR OLD.id<>NEW.id
    OR substr(OLD.captured_date,1,7) IS NOT substr(NEW.captured_date,1,7)
)
BEGIN
    DELETE FROM clip_month_slots WHERE clip_id=OLD.id;
    INSERT INTO clip_month_slots
    SELECT friend, month, coalesce(total,0)+1, clip_id
    FROM clip_month_members LEFT JOIN clip_months USING (friend,month)
    WHERE clip_id=NEW.id;
END;
