import { AdminError } from '../admin/error.ts';
import { posterVersion } from './admin.ts';
import { assetVariant, clipAssetKey, clipBucket, validSegment } from './assets.ts';
import { getStoredClip, type LifecycleEnv } from './publication.ts';
import { purgeClipUrls, purgeUrls } from './purge.ts';
import { matches } from './verify.ts';
import type { ClipVisibility } from './types.ts';

const limit = 512 * 1024;
const conflict = () => new AdminError(409,'Poster changed or another action is pending. Refresh and try again.');

// Canvas produces opaque lossy WebP. Permit a color profile, but no other metadata,
// animation, additional images or dimensions inconsistent with the VP8 key frame.
export function validateWebP(bytes: Uint8Array) {
    const invalid = () => new AdminError(400,'Expected a single 640 × 360 WebP poster.');
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const tag = (at: number) => String.fromCharCode(...bytes.subarray(at,at+4));
    const u32 = (at:number) => view.getUint32(at,true);
    if (bytes.length < 32 || tag(0) !== 'RIFF' || u32(4) !== bytes.length-8 || tag(8) !== 'WEBP') throw invalid();
    let offset = 12;
    if (tag(offset) === 'VP8X') {
        if (bytes.length < 38 || u32(16) !== 10 || u32(20) !== 32
            || (u32(24) & 0xffffff) !== 639 || (u32(27) & 0xffffff) !== 359 || tag(30) !== 'ICCP') throw invalid();
        const profile = u32(34);
        offset = 38 + profile + (profile % 2);
    }
    if (tag(offset) !== 'VP8 ' || bytes.length < offset + 20) throw invalid();
    const size = u32(offset + 4);
    const data = offset + 8;
    const frame = u32(data) & 0xffffff;
    if (data + size + size % 2 !== bytes.length || (frame & 17) !== 16
        || (frame >>> 5) === 0 || (frame >>> 5) + 10 >= size
        || (u32(data+3) & 0xffffff) !== 0x2a019d
        || view.getUint16(data+6,true) !== 640 || view.getUint16(data+8,true) !== 360) throw invalid();
}

async function readPoster(request: Request) {
    if (request.headers.get('Content-Type') !== 'image/webp') throw new AdminError(415,'Expected image/webp.');
    const timestamp = request.headers.get('X-Poster-Time-Ms') ?? '';
    if (!/^\d{1,4}$/.test(timestamp) || Number(timestamp) >= 7000 || Number(timestamp) % 20 !== 0) {
        throw new AdminError(400,'Choose a frame within the seven-second clip.');
    }
    const reader = request.body?.getReader();
    if (!reader) throw new AdminError(400,'Missing poster.');
    const bytes = new Uint8Array(limit);
    let size = 0;
    for (;;) {
        const {value,done} = await reader.read();
        if (done) break;
        if (size + value.length > limit) {
            await reader.cancel();
            throw new AdminError(413,'Poster exceeds 512 KiB.');
        }
        bytes.set(value,size);
        size += value.length;
    }
    const image = bytes.slice(0,size);
    validateWebP(image);
    const digest = await crypto.subtle.digest('SHA-256',image);
    const checksum = Array.from(new Uint8Array(digest),b => b.toString(16).padStart(2,'0')).join('');
    return {image,checksum,time:Number(timestamp)};
}

// After a crash the committed clip pointer determines which object can be retired.
async function finish(env: LifecycleEnv, id: string, lease: string, send: typeof fetch) {
    const op = await env.DB.prepare(`
        SELECT poster_key, visibility, old_keys, new_keys, pending_purge FROM clips
        JOIN clip_storage_operations ON clip_id=clips.id
        WHERE id=? AND target='poster' AND lease=? AND visibility=prior_visibility
    `).bind(id,lease).first<{poster_key:string;visibility:ClipVisibility;old_keys:string;new_keys:string;pending_purge:string}>();
    if (!op) throw conflict();
    const old = JSON.parse(op.old_keys).poster;
    const next = JSON.parse(op.new_keys).poster;
    const switched = op.poster_key === next;
    const retired = switched ? old : next;
    if ((!switched && op.poster_key !== old) || old === next || assetVariant(id,retired) !== 'poster') throw conflict();
    await clipBucket(env,op.visibility).delete(retired);
    if (switched) await purgeClipUrls(env,JSON.parse(op.pending_purge),send);
    await env.DB.prepare("DELETE FROM clip_storage_operations WHERE clip_id=? AND target='poster' AND lease=?")
        .bind(id,lease).run();
    return switched;
}

async function release(env: LifecycleEnv, id: string, lease: string) {
    await env.DB.prepare("UPDATE clip_storage_operations SET lease=NULL,leased_until=0 WHERE clip_id=? AND lease=? AND target='poster'")
        .bind(id,lease).run();
}

export async function retryPoster(env: LifecycleEnv, id: string, send: typeof fetch = fetch) {
    const lease = crypto.randomUUID();
    const claimed = await env.DB.prepare(`UPDATE clip_storage_operations SET lease=?,leased_until=unixepoch()+900
        WHERE clip_id=? AND target='poster' AND leased_until<=unixepoch() RETURNING clip_id`).bind(lease,id).first();
    if (!claimed) throw conflict();
    try {
        return { switched:await finish(env,id,lease,send) };
    } catch {
        await release(env,id,lease);
        throw new AdminError(502,'Poster cleanup remains pending. Retry cleanup.');
    }
}

export async function replacePoster(env: LifecycleEnv, id: string, request: Request, send: typeof fetch = fetch) {
    if (!validSegment(id) || new URL(request.url).search) throw new AdminError(400,'Invalid poster request.');
    const clip = await getStoredClip(env.DB,id);
    if (!clip) throw new AdminError(404,'Clip not found.');
    if (clip.pending || !clip.verified_at || !['published','draft','archived'].includes(clip.status)
        || !clip.poster_key || assetVariant(id,clip.poster_key) !== 'poster') throw conflict();
    const {image,checksum,time} = await readPoster(request);
    const expected = request.headers.get('If-Match');
    if (expected !== '"' + posterVersion(id,clip.poster_key) + '"') throw conflict();
    const lease = crypto.randomUUID();
    const key = clipAssetKey(id,lease,'poster');
    const bucket = clipBucket(env,clip.visibility);
    const purge = clip.visibility === 'public' ? purgeUrls(env.CLIP_CACHE_ORIGIN,id,[clip.poster_key]) : [];
    const reserved = await env.DB.prepare(`
        INSERT INTO clip_storage_operations (clip_id,target,prior_status,prior_visibility,lease,leased_until,
            old_keys,new_keys,pending_cleanup,pending_purge)
        SELECT id,'poster',status,visibility,?,unixepoch()+900,?,?,?,? FROM clips
        WHERE id=? AND visibility=? AND status=? AND poster_key=? AND full_key=?
        ON CONFLICT(clip_id) DO NOTHING RETURNING clip_id
    `).bind(lease,JSON.stringify({poster:clip.poster_key}),JSON.stringify({poster:key}),
        JSON.stringify([clip.poster_key]),JSON.stringify(purge),id,clip.visibility,clip.status,clip.poster_key,clip.full_key).first();
    if (!reserved) throw conflict();
    try {
        const stored = await bucket.put(key,image,{sha256:checksum,httpMetadata:{contentType:'image/webp'}});
        if (!stored || !await matches(bucket,key,'image/webp',{bytes:image.length,checksum})) throw new Error('Write failed.');
        const result = await env.DB.prepare(`UPDATE clips SET poster_key=?,poster_timestamp_ms=?,poster_bytes=?,
            poster_checksum=?,updated_at=strftime('%Y-%m-%d %H:%M:%f','now') WHERE id=? AND visibility=?
            AND poster_key=? AND full_key=? AND EXISTS (SELECT 1 FROM clip_storage_operations
                WHERE clip_id=clips.id AND target='poster' AND lease=?) RETURNING id`)
            .bind(key,time,image.length,checksum,id,clip.visibility,clip.poster_key,clip.full_key,lease).first();
        if (!result) throw conflict();
    } catch {
        // A failed D1 response can be ambiguous. Re-read the pointer before removing anything.
    }
    let switched: boolean;
    try {
        switched = await finish(env,id,lease,send);
    } catch {
        await release(env,id,lease);
        throw new AdminError(502,'Poster cleanup is pending. Retry cleanup to finish.');
    }
    if (!switched) throw new AdminError(502,'Poster replacement failed. The original poster was retained.');
    return {poster_version:posterVersion(id,key),poster_timestamp_ms:time,poster_bytes:image.length};
}
