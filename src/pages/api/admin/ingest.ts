import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { photoVariantKey } from '../../../lib/photo-variants';

export const prerender = false;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const sha256 = /^[0-9a-f]{64}$/;
const hexColor = /^#[0-9a-f]{6}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDimension(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function inRange(value: unknown, min: number, max: number): value is number {
    return typeof value === 'number' && value >= min && value <= max;
}

function parsePalette(value: unknown) {
    if (!Array.isArray(value) || value.length > 6) return null;

    const palette = [];
    for (const [rank, color] of value.entries()) {
        if (!isRecord(color)) return null;
        const { hex, proportion, lab_l, lab_a, lab_b } = color;
        if (
            color.rank !== rank || typeof hex !== 'string' || hex.length !== 7 || !hexColor.test(hex)
            || !inRange(proportion, 0, 1) || !inRange(lab_l, 0, 1)
            || typeof lab_a !== 'number' || !Number.isFinite(lab_a)
            || typeof lab_b !== 'number' || !Number.isFinite(lab_b)
        ) return null;

        palette.push({ hex, proportion, rank, lab_l, lab_a, lab_b });
    }
    return palette;
}

function parsePhoto(value: unknown) {
    if (!isRecord(value)) return null;
    const { id, checksum, visibility, width, height } = value;
    if (
        typeof id !== 'string' || id.length !== 36 || !uuid.test(id)
        || typeof checksum !== 'string' || checksum.length !== 64 || !sha256.test(checksum)
        || (visibility !== 'public' && visibility !== 'private')
        || !isDimension(width) || !isDimension(height)
    ) return null;

    const palette = parsePalette(value.palette);
    return palette && { id, checksum, visibility, width, height, palette };
}

function respond(status: number, body: { error: string } | { id: string; status: 'processing' | 'existing' | 'draft' }) {
    return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function tokenMatches(authorization: string | null, secret: string) {
    const match = authorization?.match(/^Bearer ([^\s]+)$/i);
    if (!match) return false;

    const encoder = new TextEncoder();
    const [provided, expected] = await Promise.all([
        crypto.subtle.digest('SHA-256', encoder.encode(match[1])),
        crypto.subtle.digest('SHA-256', encoder.encode(secret)),
    ]);
    // Workers adds timingSafeEqual to the standard Web Crypto API.
    const subtle = crypto.subtle as SubtleCrypto & { timingSafeEqual(a: ArrayBuffer, b: ArrayBuffer): boolean };
    return subtle.timingSafeEqual(provided, expected);
}

function findPhoto(checksum: string) {
    return env.DB.prepare('SELECT id, visibility, status FROM photos WHERE checksum = ?')
        .bind(checksum).first<{ id: string; visibility: string; status: string }>();
}

export const POST: APIRoute = async ({ request }) => {
    if (!env.INGEST_TOKEN) return respond(503, { error: 'Ingestion is unavailable.' });
    if (!await tokenMatches(request.headers.get('Authorization'), env.INGEST_TOKEN)) {
        return respond(401, { error: 'Unauthorized.' });
    }
    if (request.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
        return respond(415, { error: 'Expected application/json.' });
    }

    const body: unknown = await request.json().catch(() => null);
    const action = isRecord(body) ? body.action : undefined;
    const photo = parsePhoto(body);
    if (!photo || (action !== undefined && action !== 'reserve' && action !== 'finalize')) {
        return respond(400, { error: 'Invalid photo metadata.' });
    }

    const { id, checksum, visibility, width, height, palette } = photo;
    const bucket = visibility === 'private' ? env.PHOTOS_PRIVATE : env.PHOTOS_PUBLIC;
    const small = photoVariantKey(id, checksum, 'small');
    const medium = photoVariantKey(id, checksum, 'medium');
    const large = photoVariantKey(id, checksum, 'large');

    try {
        if (action === 'reserve') {
            await env.DB.prepare(`
                INSERT INTO photos (id, checksum, visibility, status)
                VALUES (?, ?, ?, 'processing')
                ON CONFLICT(checksum) DO NOTHING
            `).bind(id, checksum, visibility).run();
            const reserved = await findPhoto(checksum);
            if (!reserved) return respond(500, { error: 'Could not reserve the photo.' });
            if (reserved.visibility !== visibility) {
                return respond(409, { error: 'This checksum already exists with a different visibility.' });
            }
            return respond(200, {
                id: reserved.id,
                status: reserved.status === 'processing' ? 'processing' : 'existing',
            });
        }

        if (action === 'finalize') {
            const reserved = await findPhoto(checksum);
            if (!reserved || reserved.id !== id || reserved.visibility !== visibility) {
                return respond(409, { error: 'Photo reservation does not match.' });
            }
            if (reserved.status !== 'processing') return respond(200, { id, status: 'existing' });
        }

        const variants = await Promise.all([small, medium, large].map((key) => bucket.head(key)));
        if (variants.some((object) => !object || object.size === 0)) {
            return respond(422, { error: 'Missing or empty image variants in the expected bucket.' });
        }

        // The processing guard and batch transaction prevent a second finalizer from adding palette rows.
        const colors = palette.map(({ hex, proportion, rank, lab_l, lab_a, lab_b }) => env.DB.prepare(`
            INSERT INTO photo_colors (photo_id, hex, proportion, rank, lab_l, lab_a, lab_b)
            SELECT ?, ?, ?, ?, ?, ?, ?
            WHERE EXISTS (SELECT 1 FROM photos WHERE id = ? AND checksum = ? AND visibility = ? AND status = ?)
        `).bind(id, hex, proportion, rank, lab_l, lab_a, lab_b, id, checksum, visibility,
            action === 'finalize' ? 'processing' : 'draft'));

        if (action === 'finalize') {
            const results = await env.DB.batch([
                ...colors,
                env.DB.prepare(`
                    UPDATE photos SET width = ?, height = ?, small_key = ?, medium_key = ?, large_key = ?,
                        status = 'draft', updated_at = CURRENT_TIMESTAMP
                    WHERE id = ? AND checksum = ? AND visibility = ? AND status = 'processing'
                `).bind(width, height, small, medium, large, id, checksum, visibility),
            ]);
            return results.at(-1)?.meta.changes === 1
                ? respond(201, { id, status: 'draft' })
                : respond(200, { id, status: 'existing' });
        }

        await env.DB.batch([
            env.DB.prepare(`
                INSERT INTO photos (id, checksum, visibility, width, height, small_key, medium_key, large_key, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft')
            `).bind(id, checksum, visibility, width, height, small, medium, large),
            ...colors,
        ]);
    } catch (error) {
        if (error instanceof Error && /UNIQUE constraint failed: photos\.(id|checksum)\b/.test(error.message)) {
            return respond(409, { error: 'A photo with this ID or checksum already exists.' });
        }
        console.error('Photo ingestion failed.', error);
        return respond(500, { error: 'Could not register the photo.' });
    }

    return respond(201, { id, status: 'draft' });
};
