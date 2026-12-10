CREATE TABLE public_sitemap_revision (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    revision INTEGER NOT NULL
);

INSERT INTO public_sitemap_revision (id, revision) VALUES (1, 0);

CREATE TRIGGER public_sitemap_photo_insert
AFTER INSERT ON photos
WHEN NEW.status = 'published' AND NEW.visibility = 'public'
BEGIN
    UPDATE public_sitemap_revision SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER public_sitemap_photo_delete
AFTER DELETE ON photos
WHEN OLD.status = 'published' AND OLD.visibility = 'public'
BEGIN
    UPDATE public_sitemap_revision SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER public_sitemap_photo_update
AFTER UPDATE OF id, roll_id, status, visibility ON photos
WHEN (
    (OLD.status = 'published' AND OLD.visibility = 'public')
    OR (NEW.status = 'published' AND NEW.visibility = 'public')
) AND (
    OLD.id IS NOT NEW.id OR OLD.roll_id IS NOT NEW.roll_id
    OR OLD.status IS NOT NEW.status OR OLD.visibility IS NOT NEW.visibility
)
BEGIN
    UPDATE public_sitemap_revision SET revision = revision + 1 WHERE id = 1;
END;
