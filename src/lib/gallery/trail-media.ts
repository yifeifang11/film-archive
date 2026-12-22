type TrailRow =
    | { kind: 'photo'; id: string; cover: string; preview: null }
    | { kind: 'clip'; id: string; cover: string; preview: string };

// Floyd's algorithm draws distinct one-based slots in exactly count steps.
function draw(total: number, count: number) {
    const slots = new Set<number>();
    for (let bound = total - count + 1; bound <= total; bound++) {
        const candidate = 1 + Math.floor(Math.random() * bound);
        slots.add(slots.has(candidate) ? bound : candidate);
    }
    return JSON.stringify([...slots]);
}

export async function sampleTrail(db: D1Database) {
    const { results } = await db.prepare('SELECT kind, total FROM trail_totals')
        .all<{ kind: 'photo' | 'clip'; total: number }>();
    const { photo, clip } = Object.fromEntries(results.map(row => [row.kind, row.total]));
    const size = 40;
    const photos = Math.min(photo, size - Math.min(10, clip));
    const clips = Math.min(clip, size - photos);
    if (!photos && !clips) return [];

    // Drive point lookups from the sampled slots. Recheck publication in case
    // visibility changes between reading the totals and fetching the assets.
    const rows = await db.prepare(`
        SELECT 'photo' AS kind, p.id, p.small_key AS cover, NULL AS preview
        FROM json_each(?1) AS choice CROSS JOIN trail_slots AS s CROSS JOIN photos AS p
        WHERE s.kind='photo' AND s.slot=choice.value AND p.id=s.media_id
            AND p.status='published' AND p.visibility='public'
        UNION ALL
        SELECT 'clip', c.id, c.poster_key, c.preview_key
        FROM json_each(?2) AS choice CROSS JOIN trail_slots AS s CROSS JOIN clips AS c
        WHERE s.kind='clip' AND s.slot=choice.value AND c.id=s.media_id
            AND c.status='published' AND c.visibility='public'
    `).bind(draw(photo, photos), draw(clip, clips)).all<TrailRow>();
    return rows.results;
}
