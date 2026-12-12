import type { ClipCard, ClipDetail, ClipPosition } from './types';

function published(friend: boolean) {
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

export async function listClips(db: D1Database, friend: boolean, after?: ClipPosition) {
    const cursor = after ? seek(after, 'older') : { clause: '', values: [] };
    const { results } = await db.prepare(`
        SELECT id, captured_date, captured_time, visibility, width, height, poster_key, preview_key, poster_timestamp_ms
        FROM clips WHERE ${published(friend)} ${cursor.clause}
        ORDER BY captured_date DESC, sort_time DESC, id DESC LIMIT ${pageSize + 1}
    `).bind(...cursor.values).all<ClipCard>();
    return { clips: results.slice(0, pageSize), hasNext: results.length > pageSize };
}

export function findClip(db: D1Database, id: string, friend: boolean) {
    return db.prepare(`
        SELECT clips.id, captured_date, captured_time, visibility, poster_key, full_key,
            clips.description, cameras.manufacturer || ' ' || cameras.model AS camera
        FROM clips LEFT JOIN cameras ON camera_id = cameras.id
        WHERE clips.id = ? AND ${published(friend)}
    `).bind(id).first<ClipDetail>();
}

export async function clipPeople(db: D1Database, id: string, friend: boolean) {
    if (!friend) return [];
    const { results } = await db.prepare(`
        SELECT full_name FROM clips JOIN clip_people ON clip_id = clips.id
        JOIN people ON people.id = person_id
        WHERE clips.id = ? AND clips.status = 'published' ORDER BY normalized_name
    `).bind(id).all<{ full_name: string }>();
    return results.map(row => row.full_name);
}

export function clipNeighbor(db: D1Database, friend: boolean, position: ClipPosition, direction: 'older' | 'newer', offset = 0) {
    const cursor = seek(position, direction);
    const order = direction === 'older' ? 'DESC' : 'ASC';
    return db.prepare(`
        SELECT id FROM clips WHERE ${published(friend)} ${cursor.clause}
        ORDER BY captured_date ${order}, sort_time ${order}, id ${order} LIMIT 1 OFFSET ?
    `).bind(...cursor.values, offset).first<string>('id');
}
