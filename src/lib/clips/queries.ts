import type { ClipCard, ClipDetail, ClipPosition } from './types';

export function published(friend: boolean) {
    return friend ? "clips.status = 'published'" : "clips.status = 'published' AND clips.visibility = 'public'";
}

// Keep the tuple identical to the archive indexes, including unknown times.
function seek(position: ClipPosition, direction: 'older' | 'newer') {
    return {
        clause: `AND (captured_date, sort_time, id) ${direction === 'older' ? '<' : '>'} (?, ?, ?)`,
        values: [position.captured_date, position.captured_time ?? '', position.id],
    };
}

export const pageSize = 24;

function monthFilter(month?: string) {
    return month
        ? { clause: 'AND captured_date BETWEEN ? AND ?', values: [month + '-01', month + '-31'] }
        : { clause: '', values: [] };
}

export async function listClips(db: D1Database, friend: boolean, after?: ClipPosition, month?: string) {
    const range = monthFilter(month);
    const order = month ? 'ASC' : 'DESC';
    const cursor = after ? seek(after, month ? 'newer' : 'older') : { clause: '', values: [] };
    const { results } = await db.prepare(`
        SELECT id, captured_date, captured_time, visibility, width, height, poster_key, preview_key, poster_timestamp_ms
        FROM clips WHERE ${published(friend)} ${range.clause} ${cursor.clause}
        ORDER BY captured_date ${order}, sort_time ${order}, id ${order} LIMIT ${pageSize + 1}
    `).bind(...range.values, ...cursor.values).all<ClipCard>();
    return { clips: results.slice(0, pageSize), hasNext: results.length > pageSize };
}

export function findClip(db: D1Database, id: string, friend: boolean) {
    return db.prepare(`
        SELECT clips.id, captured_date, captured_time, visibility, poster_key, full_key, first_key,
            clips.description, clips.city_label, clips.camera_id, cameras.manufacturer || ' ' || cameras.model AS camera
        FROM clips LEFT JOIN cameras ON camera_id = cameras.id
        WHERE clips.id = ? AND ${published(friend)}
    `).bind(id).first<ClipDetail>();
}

export async function clipPeople(db: D1Database, id: string, friend: boolean) {
    if (!friend) return [];
    const { results } = await db.prepare(`
        SELECT people.id, substr(full_name, 1, instr(full_name || ' ', ' ') - 1) AS firstName
        FROM clips JOIN clip_people ON clip_id = clips.id
        JOIN people ON people.id = person_id
        WHERE clips.id = ? AND clips.status = 'published' ORDER BY normalized_name
    `).bind(id).all<{ id: string; firstName: string }>();
    return results;
}

export function clipNeighbor(db: D1Database, friend: boolean, position: ClipPosition, direction: 'older' | 'newer', offset = 0, month?: string) {
    const range = monthFilter(month);
    const cursor = seek(position, direction);
    const order = direction === 'older' ? 'DESC' : 'ASC';
    return db.prepare(`
        SELECT id FROM clips WHERE ${published(friend)} ${range.clause} ${cursor.clause}
        ORDER BY captured_date ${order}, sort_time ${order}, id ${order} LIMIT 1 OFFSET ?
    `).bind(...range.values, ...cursor.values, offset).first<string>('id');
}

type MonthSample = Pick<ClipCard, 'id' | 'visibility' | 'poster_key' | 'preview_key' | 'poster_timestamp_ms'>
    & { month: string; total: number };

export async function sampleClipMonths(db: D1Database, friend: boolean) {
    // Floyd's sampling algorithm draws distinct slots in at most four steps.
    // At each step the new upper bound is unused, so it replaces a duplicate draw.
    const { results } = await db.prepare(`
        WITH RECURSIVE draws(month, total, bound, candidate, picked) AS (
            SELECT month, total, total - CASE WHEN total <= 2 THEN 1 ELSE min(total,4) END,
                   abs(random()), '[]'
            FROM clip_months WHERE friend = ?1
            UNION ALL
            SELECT month, total, bound + 1, abs(random()),
                   json_insert(picked, '$[#]', CASE
                       WHEN candidate % (bound + 1) + 1 IN (SELECT value FROM json_each(picked))
                       THEN bound + 1 ELSE candidate % (bound + 1) + 1 END)
            FROM draws WHERE bound < total
        )
        SELECT draws.month, total, clips.id, visibility, poster_key, preview_key, poster_timestamp_ms
        FROM draws CROSS JOIN json_each(picked) AS choice
        CROSS JOIN clip_month_slots AS slots
        CROSS JOIN clips
        WHERE bound = total AND slots.friend = ?1 AND slots.month = draws.month
          AND slots.slot = choice.value AND clips.id = slots.clip_id AND ${published(friend)}
        ORDER BY draws.month DESC, random()
    `).bind(Number(friend)).all<MonthSample>();
    return Map.groupBy(results, clip => clip.month);
}
