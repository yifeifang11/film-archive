-- Private clip metadata. Existing capture values are unchanged until a city is selected.
ALTER TABLE clips ADD COLUMN city_label TEXT;
ALTER TABLE clips ADD COLUMN city_timezone TEXT;
ALTER TABLE clips ADD COLUMN city_auto_time INTEGER NOT NULL DEFAULT 0 CHECK (city_auto_time IN (0,1));
