import { env } from 'cloudflare:workers';
import { toOklab } from '../oklab';
import type { GalleryFilters } from './filters';
import type { PhotoSort } from './links';

export type PublicPhoto = {
    id: string;
    visibility: 'public' | 'private';
    title: string | null;
    description: string | null;
    date_taken: string | null;
    frame_number: number | null;
    roll_id: string | null;
    roll_name: string | null;
    camera: string | null;
    film_stock: string | null;
    width: number;
    height: number;
    small_key: string;
    medium_key: string;
    large_key: string;
    sort_date: string;
};

const pageSize = 24;
const publishedPublic = "photos.status = 'published' AND photos.visibility = 'public'";
function visiblePublished(friend: boolean) {
    return friend ? "photos.status = 'published' AND photos.visibility IN ('public', 'private')" : publishedPublic;
}
const sortDate = 'COALESCE(photos.date_taken, substr(photos.uploaded_at, 1, 10))';
const photoColumns = `photos.id, photos.visibility, photos.title, photos.description, photos.date_taken, photos.frame_number,
        photos.roll_id, rolls.name AS roll_name, photos.width, photos.height,
        photos.small_key, photos.medium_key, photos.large_key, ${sortDate} AS sort_date,
        cameras.manufacturer || ' ' || cameras.model AS camera,
        film_stocks.manufacturer || ' ' || film_stocks.name AS film_stock`;
const photoFrom = (friend: boolean) => `
    FROM photos
    LEFT JOIN rolls ON photos.roll_id = rolls.id
    LEFT JOIN cameras ON rolls.camera_id = cameras.id
    LEFT JOIN film_stocks ON rolls.film_stock_id = film_stocks.id
    WHERE ${visiblePublished(friend)}
`;
const photoSelect = (friend: boolean) => `SELECT ${photoColumns} ${photoFrom(friend)}`;
const colorOrder = 'color_coverage DESC, sort_date DESC, id DESC';

export function getGalleryParams(url: URL) {
    const sort: PhotoSort = url.searchParams.get('sort') === 'oldest' ? 'oldest' : 'newest';
    const page = Number(url.searchParams.get('page') ?? '1');
    return { sort, page: Number.isSafeInteger(page) && page >= 1 && page <= 100_000 ? page : 1 };
}

function positiveFraction(value: string | undefined, fallback: number) {
    const parsed = Number(value);
    return parsed > 0 && parsed <= 1 ? parsed : fallback;
}

function photoFilters(filters: GalleryFilters) {
    const clauses: string[] = [];
    const values: (string | number)[] = [];
    const metadata = [
        ['instr(lower(photos.description), lower(?)) > 0', filters.q],
        ['photos.roll_id IN (SELECT id FROM rolls WHERE camera_id = ?)', filters.camera],
        ['photos.roll_id IN (SELECT id FROM rolls WHERE film_stock_id = ?)', filters.film],
        ['photos.roll_id = ?', filters.roll],
        ['photos.date_taken >= ?', filters.fromDate],
        ['substr(photos.date_taken, 1, 10) <= ?', filters.toDate],
    ] as const;
    for (const [clause, value] of metadata) {
        if (!value) continue;
        clauses.push(clause);
        values.push(value);
    }
    return { sql: clauses.map((clause) => `AND ${clause}`).join('\n'), values };
}

function colorMatches(hex: string, filters: GalleryFilters, friend: boolean, rollId?: string) {
    const { lab_l: l, lab_a: a, lab_b: b } = toOklab(
        parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16),
    );
    const distance = positiveFraction(env.COLOR_MATCH_DISTANCE, 0.12);
    const coverage = positiveFraction(env.COLOR_MIN_COVERAGE, 0);
    const match = photoFilters(filters);
    return {
        sql: `WITH matches AS (
            SELECT ${photoColumns}, (
                SELECT SUM(proportion) FROM photo_colors WHERE photo_id = photos.id
                AND (lab_l - ?) * (lab_l - ?) + (lab_a - ?) * (lab_a - ?) + (lab_b - ?) * (lab_b - ?) <= ?
            ) AS color_coverage
            ${photoFrom(friend)}
            ${rollId ? 'AND photos.roll_id = ?' : ''}
            ${match.sql}
        ), qualified AS (SELECT * FROM matches WHERE color_coverage > 0 AND color_coverage >= ?)`,
        values: [l, l, a, a, b, b, distance ** 2, ...(rollId ? [rollId] : []), ...match.values, coverage],
    };
}

export async function listPublicPhotos(sort: PhotoSort, page: number, rollId?: string, filters: GalleryFilters = {}, friend = false) {
    const pageArgs = [pageSize + 1, (page - 1) * pageSize];
    if (filters.color) {
        const { sql, values } = colorMatches(filters.color, filters, friend, rollId);
        const { results } = await env.DB.prepare(`
            ${sql} SELECT * FROM qualified ORDER BY ${colorOrder} LIMIT ? OFFSET ?
        `).bind(...values, ...pageArgs).all<PublicPhoto>();
        return { photos: results.slice(0, pageSize), hasNext: results.length > pageSize };
    }
    const order = sort === 'oldest' ? 'ASC' : 'DESC';
    const match = photoFilters(filters);
    const result = await env.DB.prepare(`
        ${photoSelect(friend)}
        ${rollId ? 'AND photos.roll_id = ?' : ''}
        ${match.sql}
        ORDER BY sort_date ${order}, photos.id ${order}
        LIMIT ? OFFSET ?
    `).bind(...(rollId ? [rollId] : []), ...match.values, ...pageArgs).all<PublicPhoto>();
    return { photos: result.results.slice(0, pageSize), hasNext: result.results.length > pageSize };
}

type Facet = { id: string; label: string };

export async function getPublicFilterOptions(friend = false) {
    const { results } = await env.DB.prepare(`
        SELECT rolls.id AS roll_id, rolls.name AS roll_name, cameras.id AS camera_id,
            cameras.manufacturer || ' ' || cameras.model AS camera_name, film_stocks.id AS film_id,
            film_stocks.manufacturer || ' ' || film_stocks.name AS film_name
        FROM rolls
        JOIN cameras ON rolls.camera_id = cameras.id
        JOIN film_stocks ON rolls.film_stock_id = film_stocks.id
        WHERE EXISTS (SELECT 1 FROM photos WHERE photos.roll_id = rolls.id AND ${visiblePublished(friend)})
    `).all<{
        roll_id: string; roll_name: string; camera_id: string; camera_name: string; film_id: string; film_name: string;
    }>();
    const items = (id: 'roll_id' | 'camera_id' | 'film_id', name: 'roll_name' | 'camera_name' | 'film_name'): Facet[] =>
        [...new Map(results.map((row) => [row[id], row[name]])).entries()]
            .map(([itemId, label]) => ({ id: itemId, label }))
            .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
    return {
        cameras: items('camera_id', 'camera_name'),
        films: items('film_id', 'film_name'),
        rolls: items('roll_id', 'roll_name'),
    };
}

export function findPublicPhoto(id: string, friend = false) {
    return env.DB.prepare(`${photoSelect(friend)} AND photos.id = ?`).bind(id).first<PublicPhoto>();
}

export function findPublicRoll(id: string, friend = false) {
    return env.DB.prepare(`
        SELECT rolls.name,
            cameras.manufacturer || ' ' || cameras.model AS camera,
            film_stocks.manufacturer || ' ' || film_stocks.name AS film_stock
        FROM rolls
        JOIN cameras ON rolls.camera_id = cameras.id
        JOIN film_stocks ON rolls.film_stock_id = film_stocks.id
        WHERE rolls.id = ? AND EXISTS (
            SELECT 1 FROM photos WHERE photos.roll_id = rolls.id AND ${visiblePublished(friend)}
        )
    `).bind(id).first<{name: string; camera: string; film_stock: string}>();
}

type RollThumbnail = Pick<PublicPhoto, 'id' | 'visibility' | 'width' | 'small_key' | 'medium_key' | 'large_key'>
    & { roll_id: string };

export async function listVisibleRolls(friend: boolean) {
    const visibility = visiblePublished(friend);
    const [rolls, thumbnails] = await Promise.all([env.DB.prepare(`
        SELECT rolls.id, rolls.name,
            CASE
                WHEN lower(trim(cameras.model)) = lower(trim(cameras.manufacturer))
                    OR instr(lower(trim(cameras.model)), lower(trim(cameras.manufacturer)) || ' ') = 1
                THEN trim(cameras.model)
                ELSE trim(cameras.manufacturer) || ' ' || trim(cameras.model)
            END AS camera,
            film_stocks.manufacturer || ' ' || film_stocks.name AS film_stock, film_stocks.format,
            count(photos.id) AS exposures,
            min(nullif(substr(photos.date_taken, 1, 10), '')) AS first_date,
            max(nullif(substr(photos.date_taken, 1, 10), '')) AS last_date
        FROM rolls
        JOIN cameras ON rolls.camera_id = cameras.id
        JOIN film_stocks ON rolls.film_stock_id = film_stocks.id
        JOIN photos ON photos.roll_id = rolls.id AND ${visibility}
        GROUP BY rolls.id, rolls.name, cameras.id, film_stocks.id
        ORDER BY rolls.name COLLATE NOCASE, rolls.id
    `).all<{
        id: string; name: string; camera: string; film_stock: string; format: string;
        exposures: number; first_date: string | null; last_date: string | null;
    }>(), env.DB.prepare(`
        SELECT id, roll_id, visibility, width, small_key, medium_key, large_key FROM photos
        WHERE ${visibility} AND roll_id IS NOT NULL AND roll_thumbnail = 1
        ORDER BY roll_id, frame_number, id
    `).all<RollThumbnail>()]);
    const stacks = new Map<string, RollThumbnail[]>();
    for (const thumbnail of thumbnails.results) {
        const stack = stacks.get(thumbnail.roll_id) ?? [];
        stack.push(thumbnail);
        stacks.set(thumbnail.roll_id, stack);
    }
    return rolls.results.map((roll) => {
        const stack = stacks.get(roll.id) ?? [];
        const top = Math.floor(Math.random() * stack.length);
        return { ...roll, stack: [...stack.slice(top), ...stack.slice(0, top)] };
    });
}

export function getPublicPalette(id: string, friend = false) {
    return env.DB.prepare(`
        SELECT colors.hex, colors.proportion FROM photo_colors AS colors
        JOIN photos ON photos.id = colors.photo_id
        WHERE colors.photo_id = ? AND ${visiblePublished(friend)} ORDER BY colors.rank
    `).bind(id).all<{hex: string; proportion: number}>();
}

export async function getPublicNeighbors(photo: PublicPhoto, sort: PhotoSort, fromRoll: boolean, filters: GalleryFilters = {}, friend = false) {
    const roll = fromRoll ? photo.roll_id : null;
    if (filters.color) {
        const { sql, values } = colorMatches(filters.color, filters, friend, roll ?? undefined);
        const result = await env.DB.prepare(`
            ${sql}, ordered AS (
                SELECT id, LAG(id) OVER rank AS previous, LEAD(id) OVER rank AS next
                FROM qualified WINDOW rank AS (ORDER BY ${colorOrder})
            ) SELECT previous, next FROM ordered WHERE id = ?
        `).bind(...values, photo.id).first<{ previous: string | null; next: string | null }>();
        return [result?.previous ? { id: result.previous } : null, result?.next ? { id: result.next } : null];
    }
    const match = photoFilters(filters);
    const neighbor = (later: boolean) => {
        const compare = later ? '>' : '<';
        const order = later ? 'ASC' : 'DESC';
        return env.DB.prepare(`
            SELECT id FROM photos WHERE ${visiblePublished(friend)}
            AND (${sortDate}, id) ${compare} (?, ?)
            ${roll ? 'AND roll_id = ?' : ''}
            ${match.sql}
            ORDER BY ${sortDate} ${order}, id ${order} LIMIT 1
        `).bind(photo.sort_date, photo.id, ...(roll ? [roll] : []), ...match.values).first<{id: string}>();
    };
    return Promise.all([neighbor(sort === 'newest'), neighbor(sort === 'oldest')]);
}

export async function isPublicVariant(id: string, key: string) {
    return Boolean(await env.DB.prepare(`
        SELECT id FROM photos WHERE id = ? AND ${publishedPublic}
        AND ? IN (small_key, medium_key, large_key)
    `).bind(id, key).first());
}

export function isPublicWorker() {
    return !env.ADMIN_HOSTNAME;
}

export function photoLabel(photo: PublicPhoto) {
    return photo.title || (photo.frame_number === null ? `Scan ${photo.id.slice(0, 8)}` : `Frame ${photo.frame_number}`);
}
