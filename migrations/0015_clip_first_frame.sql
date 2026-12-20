-- Legacy clips continue to use the selected poster until their first frame is verified.
ALTER TABLE clips ADD COLUMN first_key TEXT CHECK (length(first_key) > 0);
ALTER TABLE clips ADD COLUMN first_bytes INTEGER CHECK (first_bytes > 0);
ALTER TABLE clips ADD COLUMN first_checksum TEXT CHECK (length(first_checksum) = 64 AND first_checksum NOT GLOB '*[^0-9a-f]*');
CREATE UNIQUE INDEX clips_first_key ON clips(first_key) WHERE first_key IS NOT NULL;

-- Preserve in-progress reservations made before the fourth asset existed.
UPDATE clips SET first_key = 'clips/' || id || '/' || encoding_version || '/first.webp'
WHERE status = 'processing' AND full_key IS NOT NULL AND encoding_version IS NOT NULL;
