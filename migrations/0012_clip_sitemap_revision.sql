CREATE TRIGGER public_sitemap_clip_insert AFTER INSERT ON clips
WHEN NEW.status = 'published' AND NEW.visibility = 'public'
BEGIN
    UPDATE public_sitemap_revision SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER public_sitemap_clip_delete AFTER DELETE ON clips
WHEN OLD.status = 'published' AND OLD.visibility = 'public'
BEGIN
    UPDATE public_sitemap_revision SET revision = revision + 1 WHERE id = 1;
END;

CREATE TRIGGER public_sitemap_clip_update AFTER UPDATE OF id, status, visibility ON clips
WHEN ((OLD.status = 'published' AND OLD.visibility = 'public')
    OR (NEW.status = 'published' AND NEW.visibility = 'public'))
    AND (OLD.id IS NOT NEW.id OR OLD.status IS NOT NEW.status OR OLD.visibility IS NOT NEW.visibility)
BEGIN
    UPDATE public_sitemap_revision SET revision = revision + 1 WHERE id = 1;
END;
