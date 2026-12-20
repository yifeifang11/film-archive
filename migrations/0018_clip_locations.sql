-- Support both the location picker and date-ordered searches within one city.
CREATE INDEX clips_public_location_idx ON clips(city_label, captured_date DESC, sort_time DESC, id DESC)
    WHERE status='published' AND visibility='public' AND city_label IS NOT NULL;
CREATE INDEX clips_friend_location_idx ON clips(city_label, captured_date DESC, sort_time DESC, id DESC)
    WHERE status='published' AND city_label IS NOT NULL;
