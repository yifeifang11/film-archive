import { env } from 'cloudflare:workers';
import { toOklab } from '../oklab';
import type { GalleryFilters } from './filters';
import type { PhotoSort } from './links';

export type GridPhoto = {
    id: string;
    visibility: 'public' | 'private';
    title: string | null;
    description: string | null;
    frame_number: string | null;
    width: number;
    height: number;
    small_key: string;
    medium_key: string;
    large_key: string;
};

export type GalleryPhoto = GridPhoto & {
    date_taken: string | null;
    roll_id: string | null;
    sort_date: string;
};

export type PublicPhoto = GalleryPhoto & {
    roll_name: string | null;
    camera: string | null;
    film_stock: string | null;
    film_format: string | null;
};

type PhotoDetail = PublicPhoto & {
    people: { id: string; firstName: string }[];
    camera_id: string | null;
    film_stock_id: string | null;
    frame_missing: number;
    frame_value: string;
    frame_padding: number;
};

const pageSize = 24;
const publishedPublic = "photos.status = 'published' AND photos.visibility = 'public'";
function visiblePublished(friend: boolean) {
    return friend ? "photos.status = 'published' AND photos.visibility IN ('public', 'private')" : publishedPublic;
}
const sortDate = 'COALESCE(photos.date_taken, substr(photos.uploaded_at, 1, 10))';
// Sort X first, longer labels first for equal numbers, and unnumbered photos last.
const frameSort = [
    'photos.frame_number IS NULL',
    "CASE WHEN photos.frame_number = 'X' THEN -1 ELSE COALESCE(CAST(photos.frame_number AS INTEGER), 0) END",
    '-COALESCE(length(photos.frame_number), 0)',
    'photos.id',
];
const gridColumns = `photos.id, photos.visibility, photos.title, photos.description, photos.frame_number,
        photos.width, photos.height, photos.small_key, photos.medium_key, photos.large_key`;
const galleryColumns = `${gridColumns}, photos.date_taken, photos.roll_id, ${sortDate} AS sort_date`;
const photoColumns = `${galleryColumns}, rolls.name AS roll_name,
        cameras.manufacturer || ' ' || cameras.model AS camera,
        film_stocks.manufacturer || ' ' || film_stocks.name AS film_stock,
        film_stocks.format AS film_format`;
const photoFrom = (friend: boolean) => `
    FROM photos
    LEFT JOIN rolls ON photos.roll_id = rolls.id
    LEFT JOIN cameras ON rolls.camera_id = cameras.id
    LEFT JOIN film_stocks ON rolls.film_stock_id = film_stocks.id
    WHERE ${visiblePublished(friend)}
`;
const colorOrder = 'color_coverage DESC, sort_date DESC, id DESC';

export function getGalleryParams(url: URL, defaultSort: PhotoSort = 'newest') {
    const requestedSort = url.searchParams.get('sort');
    const sort = requestedSort === 'oldest' || requestedSort === 'newest' ? requestedSort : defaultSort;
    const page = Number(url.searchParams.get('page') ?? '1');
    return { sort, page: Number.isSafeInteger(page) && page >= 1 && page <= 100_000 ? page : 1 };
}

function positiveFraction(value: string | undefined, fallback: number) {
    const parsed = Number(value);
    return parsed > 0 && parsed <= 1 ? parsed : fallback;
}

function photoFilters(filters: GalleryFilters, friend: boolean) {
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
    if (friend && filters.people?.length) {
        clauses.push(`photos.id IN (
            SELECT photo_id FROM photo_people
            WHERE person_id IN (SELECT value FROM json_each(?))
            GROUP BY photo_id HAVING count(*) = ?
        )`);
        const people = [...new Set(filters.people)];
        values.push(JSON.stringify(people), people.length);
    }
    return { sql: clauses.map((clause) => `AND ${clause}`).join('\n'), values };
}

function colorMatches(hex: string, filters: GalleryFilters, friend: boolean, rollId?: string) {
    const { lab_l: l, lab_a: a, lab_b: b } = toOklab(
        parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16),
    );
    const distance = positiveFraction(env.COLOR_MATCH_DISTANCE, 0.05);
    // Allow for floating-point rounding at the bounds. The exact distance test still decides matches.
    const lowerLightness = l - distance - Number.EPSILON;
    const upperLightness = l + distance + Number.EPSILON;
    const coverage = positiveFraction(env.COLOR_MIN_COVERAGE, 0);
    const match = photoFilters(filters, friend);
    return {
        sql: `WITH matches AS MATERIALIZED (
            SELECT photo_colors.photo_id, SUM(proportion ORDER BY photo_colors.rank) AS color_coverage
            FROM photo_colors INDEXED BY photo_colors_lab_l_idx
            CROSS JOIN photos ON photos.id = photo_colors.photo_id
            WHERE lab_l BETWEEN ? AND ?
                AND (lab_l - ?) * (lab_l - ?) + (lab_a - ?) * (lab_a - ?) + (lab_b - ?) * (lab_b - ?) <= ?
            AND ${visiblePublished(friend)}
            ${rollId ? 'AND photos.roll_id = ?' : ''}
            ${match.sql}
            GROUP BY photo_colors.photo_id
        ), qualified AS (
            SELECT ${galleryColumns}, matches.color_coverage
            FROM matches
            JOIN photos ON photos.id = matches.photo_id
            WHERE color_coverage > 0 AND color_coverage >= ?
        )`,
        values: [
            lowerLightness, upperLightness, l, l, a, a, b, b, distance ** 2,
            ...(rollId ? [rollId] : []), ...match.values, coverage,
        ],
    };
}

export async function listPublicRollPhotos(rollId: string, friend = false) {
    const { results } = await env.DB.prepare(`
        SELECT ${gridColumns} FROM photos
        WHERE ${visiblePublished(friend)} AND photos.roll_id = ?
        ORDER BY ${frameSort.join(', ')}
    `).bind(rollId).all<GridPhoto>();
    return results;
}

export async function listPublicPhotos(sort: PhotoSort, page: number, rollId?: string, filters: GalleryFilters = {}, friend = false) {
    const pageArgs = [pageSize + 1, (page - 1) * pageSize];
    if (filters.color) {
        const { sql, values } = colorMatches(filters.color, filters, friend, rollId);
        const { results } = await env.DB.prepare(`
            ${sql} SELECT * FROM qualified ORDER BY ${colorOrder} LIMIT ? OFFSET ?
        `).bind(...values, ...pageArgs).all<GalleryPhoto>();
        return { photos: results.slice(0, pageSize), hasNext: results.length > pageSize };
    }
    const order = sort === 'oldest' ? 'ASC' : 'DESC';
    const match = photoFilters(filters, friend);
    const result = await env.DB.prepare(`
        SELECT ${galleryColumns} FROM photos
        WHERE ${visiblePublished(friend)}
        ${rollId ? 'AND photos.roll_id = ?' : ''}
        ${match.sql}
        ORDER BY sort_date ${order}, photos.id ${order}
        LIMIT ? OFFSET ?
    `).bind(...(rollId ? [rollId] : []), ...match.values, ...pageArgs).all<GalleryPhoto>();
    return { photos: result.results.slice(0, pageSize), hasNext: result.results.length > pageSize };
}

type Facet = { id: string; label: string };

export async function getFriendPeopleOptions(friend: boolean) {
    if (!friend) return undefined;
    const { results } = await env.DB.prepare(`
        SELECT people.id, full_name AS label FROM people
        WHERE EXISTS (
            SELECT 1 FROM photo_people
            JOIN photos ON photos.id = photo_people.photo_id
            WHERE photo_people.person_id = people.id AND ${visiblePublished(friend)}
        )
        ORDER BY normalized_name, people.id
    `).all<Facet>();
    return results;
}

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

export async function findPublicPhoto(id: string, friend = false): Promise<PhotoDetail | null> {
    // Only friend requests read tags. The admin editor normalizes whitespace in full names.
    const tags = friend ? `(
        SELECT json_group_array(json_object(
            'id', people.id, 'firstName', substr(full_name, 1, instr(full_name || ' ', ' ') - 1)
        ) ORDER BY normalized_name)
        FROM photo_people JOIN people ON people.id = photo_people.person_id
        WHERE photo_people.photo_id = photos.id
    )` : 'NULL';
    // Pass the frame value through JavaScript as text to preserve SQLite integer precision.
    const row = await env.DB.prepare(`
        SELECT ${photoColumns}, cameras.id AS camera_id, film_stocks.id AS film_stock_id,
            ${tags} AS people_json, photos.frame_missing, CAST(photos.frame_value AS TEXT) AS frame_value, photos.frame_padding
        ${photoFrom(friend)}
        AND photos.id = ?
    `).bind(id).first<Omit<PhotoDetail, 'people'> & { people_json: string | null }>();
    if (!row) return null;
    const { people_json, ...photo } = row;
    return { ...photo, people: people_json ? JSON.parse(people_json) : [] };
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

export async function listVisibleRolls(friend: boolean, preview = false) {
    const visibility = visiblePublished(friend);
    const stats = friend ? 'total' : 'public';
    const [rolls, thumbnails] = await Promise.all([env.DB.prepare(`
        SELECT rolls.id, rolls.name, rolls.film_stock_id, film_stocks.manufacturer AS film_manufacturer,
            film_stocks.name AS film_name, film_stocks.iso AS film_iso,
            CASE
                WHEN lower(trim(cameras.model)) = lower(trim(cameras.manufacturer))
                    OR instr(lower(trim(cameras.model)), lower(trim(cameras.manufacturer)) || ' ') = 1
                THEN trim(cameras.model)
                ELSE trim(cameras.manufacturer) || ' ' || trim(cameras.model)
            END AS camera,
            film_stocks.manufacturer || ' ' || film_stocks.name AS film_stock, film_stocks.format,
            rolls.${stats}_exposure_count AS exposures,
            rolls.${stats}_first_date AS first_date,
            rolls.${stats}_last_date AS last_date
        FROM rolls
        JOIN cameras ON rolls.camera_id = cameras.id
        JOIN film_stocks ON rolls.film_stock_id = film_stocks.id
        WHERE rolls.${stats}_exposure_count > 0
        ORDER BY rolls.name COLLATE NOCASE, rolls.id
    `).all<{
        id: string; name: string; camera: string; film_stock: string; format: string;
        film_stock_id: string; film_manufacturer: string; film_name: string; film_iso: number;
        exposures: number; first_date: string | null; last_date: string | null;
    }>(), env.DB.prepare(`
        SELECT id, roll_id, visibility, width, small_key, medium_key, large_key
        FROM photos INDEXED BY photos_roll_thumbnails_idx
        WHERE ${visibility} AND roll_id IS NOT NULL AND roll_thumbnail = 1
        ORDER BY roll_id, frame_missing, frame_value, frame_padding, id
    `).all<RollThumbnail>()]);
    const stacks = new Map<string, RollThumbnail[]>();
    for (const thumbnail of thumbnails.results) {
        const stack = stacks.get(thumbnail.roll_id) ?? [];
        stack.push(thumbnail);
        stacks.set(thumbnail.roll_id, stack);
    }
    return rolls.results.map((roll) => {
        const stack = stacks.get(roll.id) ?? [];
        const top = preview ? 0 : Math.floor(Math.random() * stack.length);
        return { ...roll, stack: [...stack.slice(top), ...stack.slice(0, top)] };
    });
}

export function getPublicPalette(id: string, friend = false) {
    return env.DB.prepare(`
        SELECT colors.hex, colors.proportion FROM photo_colors AS colors
        JOIN photos ON photos.id = colors.photo_id
        WHERE colors.photo_id = ? AND ${visiblePublished(friend)}
        ORDER BY colors.proportion ASC, colors.rank ASC
    `).bind(id).all<{hex: string; proportion: number}>();
}

export async function getPublicNeighbors(photo: PhotoDetail, friend = false) {
    if (!photo.roll_id) return [null, null];
    const neighbor = (later: boolean) => {
        const compare = later ? '>' : '<';
        const order = later ? 'ASC' : 'DESC';
        return env.DB.prepare(`
            SELECT id FROM photos WHERE ${visiblePublished(friend)}
            AND roll_id = ?
            AND (frame_missing, frame_value, frame_padding, id) ${compare} (?, ?, ?, ?)
            ORDER BY frame_missing ${order}, frame_value ${order}, frame_padding ${order}, id ${order}
            LIMIT 1
        `).bind(photo.roll_id, photo.frame_missing, photo.frame_value, photo.frame_padding, photo.id).first<{id: string}>();
    };
    return Promise.all([neighbor(false), neighbor(true)]);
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

export function photoLabel(photo: Pick<GalleryPhoto, 'id' | 'title' | 'frame_number'>) {
    return photo.title || (photo.frame_number === null ? `Scan ${photo.id.slice(0, 8)}` : `Frame ${photo.frame_number}`);
}
