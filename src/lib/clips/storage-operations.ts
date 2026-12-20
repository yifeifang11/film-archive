import { AdminError } from '../admin/error.ts';
import { assetVariant, clipAssetKey, clipBucket } from './assets.ts';
import { getStoredClip, keysFor, requirePublishable, verifyAssets,
    type Keys, type LifecycleEnv, type StoredClip } from './publication.ts';
import { purgeClipUrls, purgeUrls } from './purge.ts';
import { mime, variants } from './selection.ts';
import type { ClipStatus, ClipVisibility } from './types.ts';
import { matches } from './verify.ts';

export type ClipAction = ClipVisibility | 'archive' | 'unpublish' | 'delete';
type Operation = {
    prior_status: ClipStatus;
    prior_visibility: ClipVisibility;
    phase: 'reserved' | 'switched';
    old_keys: string;
    new_keys: string;
    pending_cleanup: string;
    pending_purge: string;
};

function conflict(): never {
    throw new AdminError(409,'Clip changed or operation already running. Retry the pending action.');
}

function checkedKeys(id: string, keys: Keys, allowMissing = false) {
    for (const v of variants) {
        if ((allowMissing || v === 'first') && !keys[v]) continue;
        if (!keys[v] || assetVariant(id,keys[v]) !== v) throw new AdminError(409,'Invalid stored clip key.');
    }
    return keys;
}

async function reserve(env: LifecycleEnv, clip: StoredClip, target: ClipAction, lease: string) {
    const db = env.DB;
    const { id, status, visibility } = clip;
    const move = target === 'private' || target === 'public';
    if (clip.pending) {
        // Only the original action can recover an expired or explicitly released lease.
        const result = await db.prepare(`
            UPDATE clip_storage_operations SET lease=?, leased_until=unixepoch()+900
            WHERE clip_id=? AND target=? AND leased_until<=unixepoch()
        `).bind(lease,id,target).run();
        if (result.meta.changes !== 1) conflict();
        return;
    }
    if (status === 'processing' || (status === 'failed' && target !== 'delete')) {
        throw new AdminError(409,'Clip ingestion is incomplete.');
    }
    if (move && status === 'published') requirePublishable(env,clip,target);
    const oldKeys = checkedKeys(id,keysFor(clip),target === 'delete');
    // Never reuse a key when moving back to a bucket. Late cleanup cannot remove a newer version.
    const nextKeys = move ? {
        full:clipAssetKey(id,lease,'full'), preview:clipAssetKey(id,lease,'preview'), poster:clipAssetKey(id,lease,'poster'),
        first:oldKeys.first ? clipAssetKey(id,lease,'first') : null,
    } : oldKeys;
    const keys = Object.values(oldKeys).filter(Boolean);
    const purge = visibility === 'public' ? purgeUrls(env.CLIP_CACHE_ORIGIN,id,keys) : [];
    const [reserved] = await db.batch([
        db.prepare(`
            INSERT INTO clip_storage_operations (clip_id,target,prior_status,prior_visibility,lease,leased_until,
                old_keys,new_keys,pending_cleanup,pending_purge)
            SELECT id,?,status,visibility,?,unixepoch()+900,?,?,?,? FROM clips
            WHERE id=? AND status=? AND visibility=? AND full_key IS ? AND preview_key IS ? AND poster_key IS ? AND first_key IS ?
            ON CONFLICT(clip_id) DO NOTHING
        `).bind(target,lease,JSON.stringify(oldKeys),JSON.stringify(nextKeys),
            JSON.stringify(move || target === 'delete' ? keys : []),JSON.stringify(purge),
            id,status,visibility,clip.full_key,clip.preview_key,clip.poster_key,clip.first_key),
        // Revoke both visitor paths atomically with reservation, before any R2 or purge calls.
        db.prepare(`UPDATE clips SET status='archived' WHERE id=? AND EXISTS
            (SELECT 1 FROM clip_storage_operations WHERE clip_id=clips.id AND lease=?) RETURNING id`).bind(id,lease),
    ]);
    if (reserved.meta.changes !== 1) conflict();
}

async function copyAssets(clip: StoredClip, from: R2Bucket, to: R2Bucket, old: Keys, next: Keys, renew: () => Promise<void>) {
    for (const v of variants) {
        if (v === 'first' && !clip.first_key && !old.first && !next.first) continue;
        if (!old[v] || !next[v]) conflict();
        const expected = {bytes:clip[`${v}_bytes`],checksum:clip[`${v}_checksum`]};
        if (await matches(to,next[v],mime[v],expected)) continue;
        await renew();
        const source = await from.get(old[v]);
        if (!source || source.size !== expected.bytes || source.httpMetadata?.contentType !== mime[v]) {
            await source?.body.cancel();
            throw new AdminError(409,`Missing or invalid source ${v}. Restore it and retry.`);
        }
        await to.put(next[v],source.body,{ sha256:expected.checksum, httpMetadata:{contentType:mime[v]} });
    }
    await verifyAssets(to,clip,next);
}

export async function changeClip(env: LifecycleEnv, id: string, target: ClipAction, send: typeof fetch = fetch) {
    const db = env.DB;
    const clip = await getStoredClip(db,id);
    if (!clip) {
        if (target === 'delete') return { outcome:'skipped' };
        throw new AdminError(404,'Clip not found.');
    }
    if (!clip.pending && (clip.visibility === target || (target === 'archive' && clip.status === 'archived')
        || (target === 'unpublish' && clip.status === 'draft'))) {
        return { outcome:'skipped', status:clip.status, visibility:clip.visibility };
    }
    const lease = crypto.randomUUID();
    await reserve(env,clip,target,lease);
    async function renew() {
        const result = await db.prepare(`UPDATE clip_storage_operations SET leased_until=unixepoch()+900
            WHERE clip_id=? AND lease=?`).bind(id,lease).run();
        if (result.meta.changes !== 1) conflict();
    }
    try {
        const op = await db.prepare(`SELECT prior_status,prior_visibility,phase,old_keys,new_keys,pending_cleanup,pending_purge
            FROM clip_storage_operations WHERE clip_id=? AND lease=?`).bind(id,lease).first<Operation>();
        if (!op) conflict();
        const move = target === 'private' || target === 'public';
        const visibility = move ? target : op.prior_visibility;
        const status = target === 'archive' ? 'archived' : target === 'unpublish' ? 'draft' : op.prior_status;
        const old = checkedKeys(id,JSON.parse(op.old_keys),target === 'delete');
        const next = checkedKeys(id,JSON.parse(op.new_keys),target === 'delete');
        const source = clipBucket(env,op.prior_visibility);
        if (move) {
            if (status === 'published') requirePublishable(env,clip,visibility);
            const destination = clipBucket(env,visibility);
            if (op.phase === 'reserved') {
                await copyAssets(clip,source,destination,old,next,renew);
                const [switched] = await db.batch([
                    db.prepare(`UPDATE clips SET visibility=?,full_key=?,preview_key=?,poster_key=?,first_key=?
                        WHERE id=? AND status='archived' AND EXISTS
                        (SELECT 1 FROM clip_storage_operations WHERE clip_id=clips.id AND lease=?) RETURNING id`)
                        .bind(visibility,next.full,next.preview,next.poster,next.first ?? null,id,lease),
                    db.prepare(`UPDATE clip_storage_operations SET phase='switched' WHERE clip_id=? AND lease=?`).bind(id,lease),
                ]);
                if (switched.results.length !== 1) conflict();
            } else {
                await verifyAssets(destination,clip,next);
            }
        }
        const cleanup: string[] = JSON.parse(op.pending_cleanup);
        if (cleanup.some(key => !Object.values(old).includes(key))) conflict();
        if (cleanup.length) {
            await renew();
            if (target === 'delete') {
                await Promise.all([env.PUBLIC_CLIPS.delete(cleanup),env.PRIVATE_CLIPS.delete(cleanup)]);
            } else if (move) {
                await source.delete(cleanup);
            }
        }
        await renew();
        await purgeClipUrls(env,JSON.parse(op.pending_purge),send);
        const release = db.prepare('DELETE FROM clip_storage_operations WHERE clip_id=? AND lease=?').bind(id,lease);
        if (target === 'delete') {
            // The operation FK is RESTRICT. Delete the clip only if this batch removed our lease.
            const [,deleted] = await db.batch([release,
                db.prepare("DELETE FROM clips WHERE changes()=1 AND id=? AND status='archived' RETURNING id").bind(id),
            ]);
            if (deleted.results.length !== 1) conflict();
            return { outcome:'deleted' };
        }
        const [restored] = await db.batch([
            db.prepare(`UPDATE clips SET status=?, published_at=CASE WHEN ?='published' THEN published_at END,
                updated_at=CURRENT_TIMESTAMP WHERE id=? AND EXISTS
                (SELECT 1 FROM clip_storage_operations WHERE clip_id=clips.id AND lease=?) RETURNING id`)
                .bind(status,status,id,lease),
            release,
        ]);
        if (restored.results.length !== 1) conflict();
        return { outcome:'updated', status, visibility };
    } catch (error) {
        await db.prepare('UPDATE clip_storage_operations SET lease=NULL,leased_until=0 WHERE clip_id=? AND lease=?')
            .bind(id,lease).run();
        if (error instanceof AdminError) throw error;
        console.error('Clip storage operation interrupted.',error);
        throw new AdminError(502,'Storage interrupted. Retry the same clip action.');
    }
}
