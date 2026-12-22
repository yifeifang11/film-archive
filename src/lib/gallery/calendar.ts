import { published } from '../clips/queries';
import { visiblePublished } from './photos';

export type CalendarDay = {
    day: string;
    id: string;
    visibility: 'public' | 'private';
    kind: 'photo' | 'clip';
    cover: string;
    photos: number;
    clips: number;
};

export async function calendarYear(db: D1Database, friend: boolean, requested: string | null) {
    const photos = visiblePublished(friend);
    const clips = published(friend);
    const { results } = await db.prepare(`
        SELECT substr(date_taken,1,7) AS month FROM photos
        WHERE ${photos} AND date_taken IS NOT NULL
            AND date(substr(date_taken,1,10), '+0 days') = substr(date_taken,1,10)
        UNION
        SELECT substr(captured_date,1,7) FROM clips WHERE ${clips} AND captured_date IS NOT NULL
        ORDER BY month
    `).all<{ month: string }>();
    const years = [...new Set(results.map(row => row.month.slice(0, 4)))];
    const year = requested && /^[1-9]\d{3}$/.test(requested) ? requested
        : years[0] ?? String(new Date().getUTCFullYear());
    // Only the archive's first year omits leading empty months. CalendarMonth uses zero-based months.
    const startMonth = results.length && year === years[0] ? Number(results[0].month.slice(5)) - 1 : 0;
    const days = new Map<string, CalendarDay>();
    if (years.includes(year)) {
        // Rank both media types together. A day-based offset keeps covers stable across visits.
        const rows = await db.prepare(`
            WITH media AS (
                SELECT substr(date_taken,1,10) AS day, id, visibility, 'photo' AS kind, small_key AS cover
                FROM photos WHERE ${photos} AND date_taken >= ?1 AND date_taken < ?2
                UNION ALL
                SELECT captured_date, id, visibility, 'clip', poster_key
                FROM clips WHERE ${clips} AND captured_date >= ?1 AND captured_date < ?2
            ), ranked AS (
                SELECT *, sum(kind='photo') OVER w AS photos, sum(kind='clip') OVER w AS clips,
                    row_number() OVER (PARTITION BY day ORDER BY id, kind) AS position
                FROM media WINDOW w AS (PARTITION BY day)
            )
            SELECT * FROM ranked WHERE position = 1 + (CAST(julianday(day) AS INTEGER) % (photos + clips))
        `).bind(year + '-01-01', year + '-13-01').all<CalendarDay>();
        for (const row of rows.results) days.set(row.day, row);
    }
    return { year, startMonth, days, previous: years.findLast(y => y < year), next: years.find(y => y > year) };
}
