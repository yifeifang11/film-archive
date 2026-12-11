import { clipAssetKey } from './assets.ts';
import { captureTime, encoding, mime, validStart, variants, type Manifest, type Selection } from './selection.ts';
import type { ClipStatus, ClipVisibility } from './types';

type Bindings = Pick<Cloudflare.Env,'DB'|'PUBLIC_CLIPS'|'PRIVATE_CLIPS'|'CLIP_INGEST_TOKEN'|'ADMIN_HOSTNAME'>;
const digest = /^[a-f0-9]{64}$/;
const json = (body: unknown, status = 200) => Response.json(body, {
    status, headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
});
const fail = (error: string, status: number) => json({ error }, status);
const record = (value: unknown): value is Record<string,unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

function validSelection(s: unknown): s is Selection {
    return record(s) && typeof s.checksum === 'string' && digest.test(s.checksum)
        && typeof s.filename === 'string' && /^[^/\\\u0000-\u001f]{1,255}\.mp4$/i.test(s.filename)
        && typeof s.startFrame === 'number' && typeof s.durationMs === 'number' && validStart(s.startFrame,s.durationMs)
        && (s.visibility === 'public' || s.visibility === 'private') && typeof s.hasAudio === 'boolean'
        && [s.make,s.model,s.recordedAt,s.timezone].every(v => v === null || (typeof v === 'string' && v.length <= 256));
}

function validManifest(m: unknown): m is Manifest {
    return record(m) && variants.every(name => {
        const asset = m[name];
        return record(asset) && typeof asset.checksum === 'string' && digest.test(asset.checksum)
            && typeof asset.bytes === 'number' && Number.isSafeInteger(asset.bytes) && asset.bytes > 0;
    });
}

function cameraName(make: string, model: string) {
    const normalize = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
    const brand = normalize(make);
    const name = normalize(model);
    return JSON.stringify([brand, name.startsWith(brand + ' ') ? name.slice(brand.length + 1) : name]);
}

async function matchCamera(db: D1Database, s: Selection) {
    if (!s.make?.trim() || !s.model?.trim()) return null;
    const name = cameraName(s.make,s.model);
    const { results } = await db.prepare('SELECT id, manufacturer, model FROM cameras')
        .all<{ id: string; manufacturer: string; model: string }>();
    const matches = results.filter(c => cameraName(c.manufacturer,c.model) === name);
    return matches.length === 1 ? matches[0].id : null;
}

async function reserve(db: D1Database, s: Selection) {
    const id = crypto.randomUUID();
    const estimated = captureTime(s);
    const camera = await matchCamera(db,s);
    // Allocate every object key before any upload. A retry owns the same three keys.
    await db.prepare(`
        INSERT INTO clips (id, source_checksum, source_filename, source_duration_ms, selection_start_frame,
            visibility, source_width, source_height, source_fps_num, source_fps_den, source_has_audio,
            source_make, source_model, camera_id, source_recorded_at, source_timezone, timestamp_provenance,
            estimated_captured_at, captured_date, captured_time, encoding_version, full_key, preview_key, poster_key)
        VALUES (?, ?, ?, ?, ?, ?, 1920, 1080, 50, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(source_checksum, selection_start_frame, duration_ms) DO NOTHING
    `).bind(id,s.checksum,s.filename,s.durationMs,s.startFrame,s.visibility,+s.hasAudio,s.make,s.model,camera,
        s.recordedAt,s.timezone,estimated ? 'ExifTool:DateTimeOriginal' : s.recordedAt ? 'ambiguous' : 'missing',
        estimated,estimated?.slice(0,10) ?? null,estimated?.slice(11,19) ?? null,encoding,
        ...variants.map(v => clipAssetKey(id,encoding,v))).run();
}

async function matches(bucket: R2Bucket, key: string, type: string, expected: Manifest['full']) {
    const object = await bucket.head(key);
    if (!object || object.size !== expected.bytes || object.httpMetadata?.contentType !== type) return false;
    let hash = object.checksums.sha256;
    if (!hash) {
        // Some S3 writes expose only an ETag. Verify the actual stream in that case.
        const data = await bucket.get(key, { onlyIf: { etagMatches: object.etag } });
        if (!data || !('body' in data)) return false;
        const stream = new crypto.DigestStream('SHA-256');
        await data.body.pipeTo(stream);
        hash = await stream.digest;
    }
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('') === expected.checksum;
}

async function ingest(env: Bindings, body: Record<string,unknown>, s: Selection) {
    const db = env.DB;
    if (body.action === 'reserve') await reserve(db,s);
    const row = await db.prepare(`
        SELECT id, status, visibility, source_has_audio, encoding_version, full_key, preview_key, poster_key
        FROM clips WHERE source_checksum=? AND selection_start_frame=? AND duration_ms=7000
    `).bind(s.checksum,s.startFrame).first<{
        id: string; status: ClipStatus; visibility: ClipVisibility; source_has_audio: number;
        encoding_version: string; full_key: string; preview_key: string; poster_key: string;
    }>();
    if (!row || (body.action === 'finalize' && body.id !== row.id)) return fail('Reservation mismatch.',409);
    const { id, visibility } = row;
    if (row.status !== 'processing') return json({ id, visibility, status: 'existing' });
    if (row.encoding_version !== encoding || row.source_has_audio !== +s.hasAudio || s.visibility !== visibility) {
        return fail('Resume with the original visibility, source and encoding profile.',409);
    }
    if (body.action === 'reserve') return json({ id, visibility, status: 'processing' });
    const assets = body.assets;
    if (!validManifest(assets)) return fail('Invalid asset manifest.',400);
    const bucket = visibility === 'public' ? env.PUBLIC_CLIPS : env.PRIVATE_CLIPS;
    for (const v of variants) {
        const key = clipAssetKey(id,encoding,v);
        if (row[`${v}_key`] !== key || !await matches(bucket,key,mime[v],assets[v])) {
            return fail(`Missing or mismatched ${v} asset. Retry with the original verified files.`,422);
        }
    }
    const result = await db.prepare(`
        UPDATE clips SET status='draft', width=1920, height=1080, fps_num=50, fps_den=1,
            has_audio=source_has_audio, poster_timestamp_ms=3500, verified_at=CURRENT_TIMESTAMP,
            updated_at=CURRENT_TIMESTAMP, full_bytes=?, full_checksum=?, preview_bytes=?, preview_checksum=?,
            poster_bytes=?, poster_checksum=?
        WHERE id=? AND status='processing' AND visibility=? AND encoding_version=?
            AND full_key=? AND preview_key=? AND poster_key=?
    `).bind(...variants.flatMap(v => [assets[v].bytes,assets[v].checksum]),id,visibility,encoding,
        row.full_key,row.preview_key,row.poster_key).run();
    return result.meta.changes === 1 ? json({ id, visibility, status:'draft' },201)
        : json({ id, visibility, status:'existing' });
}

async function authorized(request: Request, secret: string) {
    const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return false;
    const bytes = new TextEncoder();
    const key = await crypto.subtle.importKey('raw',bytes.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
    const signature = await crypto.subtle.sign('HMAC',key,bytes.encode(secret));
    return crypto.subtle.verify('HMAC',key,signature,bytes.encode(token));
}

export async function clipIngest(request: Request, env: Bindings) {
    if (env.ADMIN_HOSTNAME) return fail('Not found.',404);
    if (!env.CLIP_INGEST_TOKEN) return fail('Clip ingestion is disabled.',503);
    if (!await authorized(request,env.CLIP_INGEST_TOKEN)) return fail('Unauthorized.',401);
    if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return fail('Expected JSON.',415);
    const length = Number(request.headers.get('Content-Length'));
    if (length > 16384) return fail('Metadata too large.',413);
    const reader = request.body?.getReader();
    if (!reader) return fail('Missing metadata.',400);
    const decoder = new TextDecoder();
    let text = '', size = 0;
    for (;;) {
        const { value,done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 16384) {
            await reader.cancel();
            return fail('Metadata too large.',413);
        }
        text += decoder.decode(value,{stream:true});
    }
    let body: unknown;
    try { body = JSON.parse(text + decoder.decode()); } catch { return fail('Invalid JSON.',400); }
    if (!record(body) || !validSelection(body.selection) || (body.action !== 'reserve' && body.action !== 'finalize')) return fail('Invalid selection.',400);
    try {
        return await ingest(env,body,body.selection);
    } catch {
        return fail('Clip storage unavailable. Retry this selection.',503);
    }
}
