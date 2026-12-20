import { AdminError } from '../admin/error.ts';
import { assetVariant, clipBucket, validSegment, type ClipStore } from './assets.ts';
import type { ClipAsset, ClipStatus, ClipVisibility } from './types.ts';
import { mime, variants } from './selection.ts';
import { matches } from './verify.ts';

export type LifecycleEnv = ClipStore & {
    ALLOW_PRIVATE_PUBLICATION?: string;
    CLIP_PURGE_ZONE_ID?: string;
    CLIP_PURGE_TOKEN?: string;
};

export type Keys = Record<ClipAsset, string>;
export type StoredClip = {
    id: string;
    visibility: ClipVisibility;
    status: ClipStatus;
    captured_date: string | null;
    capture_date_confirmed: number;
    verified_at: string | null;
    pending: string | null;
} & Record<`${ClipAsset}_key` | `${ClipAsset}_checksum`,string> & Record<`${ClipAsset}_bytes`,number>;

export function getStoredClip(db: D1Database, id: string) {
    if (!validSegment(id)) throw new AdminError(404,'Clip not found.');
    return db.prepare(`
        SELECT id, visibility, status, captured_date, capture_date_confirmed, verified_at,
            full_key, full_bytes, full_checksum, preview_key, preview_bytes, preview_checksum,
            poster_key, poster_bytes, poster_checksum, first_key, first_bytes, first_checksum, target AS pending
        FROM clips LEFT JOIN clip_storage_operations ON clip_id = clips.id WHERE id = ?
    `).bind(id).first<StoredClip>();
}

export function keysFor(clip: StoredClip): Keys {
    return { full:clip.full_key, preview:clip.preview_key, poster:clip.poster_key, first:clip.first_key };
}

export function requirePublishable(env: LifecycleEnv, clip: StoredClip, visibility: ClipVisibility) {
    if (!clip.captured_date || !clip.capture_date_confirmed || !clip.verified_at) {
        throw new AdminError(409,'Verify all assets and confirm the capture date first.');
    }
    if (visibility === 'private' && env.ALLOW_PRIVATE_PUBLICATION !== 'true') {
        throw new AdminError(409,'Private publishing is disabled. Unpublish before moving to private storage.');
    }
}

export async function verifyAssets(bucket: R2Bucket, clip: StoredClip, keys: Keys) {
    for (const v of variants) {
        if (v === 'first' && !clip.first_key && !keys.first) continue;
        const expected = { bytes:clip[`${v}_bytes`], checksum:clip[`${v}_checksum`] };
        if (!keys[v] || assetVariant(clip.id,keys[v]) !== v || !await matches(bucket,keys[v],mime[v],expected)) {
            throw new AdminError(409,`Missing or invalid ${v} asset.`);
        }
    }
}

export async function publishClip(env: LifecycleEnv, id: string) {
    const clip = await getStoredClip(env.DB,id);
    if (!clip) throw new AdminError(404,'Clip not found.');
    if (clip.pending) throw new AdminError(409,'Finish the pending storage operation first.');
    if (clip.status === 'published') return { status:clip.status, outcome:'skipped' };
    if (clip.status !== 'draft') throw new AdminError(409,'Only a draft can be published.');
    requirePublishable(env,clip,clip.visibility);
    await verifyAssets(clipBucket(env,clip.visibility),clip,keysFor(clip));
    const result = await env.DB.prepare(`
        UPDATE clips SET status='published', published_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP
        WHERE id=? AND status='draft' AND visibility=? AND captured_date=? AND capture_date_confirmed=1
            AND verified_at=? AND full_key=? AND preview_key=? AND poster_key=?
            AND first_key IS ? AND first_checksum IS ? AND first_bytes IS ?
            AND full_checksum=? AND preview_checksum=? AND poster_checksum=?
            AND full_bytes=? AND preview_bytes=? AND poster_bytes=?
            AND NOT EXISTS (SELECT 1 FROM clip_storage_operations WHERE clip_id=clips.id) RETURNING id
    `).bind(id,clip.visibility,clip.captured_date,clip.verified_at,clip.full_key,clip.preview_key,clip.poster_key,
        clip.first_key,clip.first_checksum,clip.first_bytes,clip.full_checksum,clip.preview_checksum,clip.poster_checksum,clip.full_bytes,clip.preview_bytes,clip.poster_bytes).first();
    if (!result) throw new AdminError(409,'Clip changed. Refresh and retry.');
    return { status:'published', outcome:'updated' };
}
