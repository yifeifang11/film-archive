import { env } from 'cloudflare:workers';
import { photoVariantKey, photoVariants } from '../photo-variants';
import { AdminError } from './access';
import { getPhotoStorage } from './photo-storage';

export type StorageAction = 'public' | 'private' | 'delete';

function bucketFor(visibility: 'public' | 'private') {
    return visibility === 'public' ? env.PHOTOS_PUBLIC : env.PHOTOS_PRIVATE;
}

function purgeSettings() {
    if (!env.PUBLIC_PHOTOS_BASE_URL) return null;
    const origin = URL.parse(env.PUBLIC_PHOTOS_BASE_URL);
    const zone = env.PUBLIC_PHOTOS_ZONE_ID;
    const token = env.PUBLIC_PHOTOS_PURGE_TOKEN;
    if (!origin || origin.protocol !== 'https:' || origin.username || origin.password || origin.search || origin.hash
        || !zone || !/^[a-f0-9]{32}$/i.test(zone) || !token) {
        throw new AdminError(409, 'Configure the public image CDN purge settings before removing public variants.');
    }
    return { origin: origin.href.replace(/\/$/, ''), zone, token };
}

async function purgePublicKeys(settings: ReturnType<typeof purgeSettings>, keys: string[]) {
    if (!settings || !keys.length) return;
    const files = keys.map((key) => settings.origin + '/' + key.split('/').map(encodeURIComponent).join('/'));
    const response = await fetch(`https://api.cloudflare.com/client/v4/zones/${settings.zone}/purge_cache`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${settings.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ files }),
        signal: AbortSignal.timeout(15_000),
    });
    const result = await response.json().catch(() => null) as { success?: boolean } | null;
    if (!response.ok || result?.success !== true) {
        throw new AdminError(502, 'Cloudflare could not purge the public image URLs. Retry this operation.');
    }
}

export async function runStorageOperation(id: string, target: StorageAction) {
    const photo = await getPhotoStorage(id);
    if (!photo) {
        if (target === 'delete') return;
        throw new AdminError(404, 'Photo not found.');
    }
    if (photo.status === 'processing') throw new AdminError(409, 'Wait for ingestion to finish first.');
    const keys = photoVariants.map(({ size }) => photo[`${size}_key`]
        ?? (target === 'delete' ? photoVariantKey(id, photo.checksum, size) : null))
        .filter((key): key is string => Boolean(key));
    const purge = photo.visibility === 'public' && target !== 'public' && keys.length ? purgeSettings() : null;
    const lease = crypto.randomUUID();

    // Put the photo behind the existing publication checks before touching its files.
    const [reserved] = await env.DB.batch([
        env.DB.prepare(`
            INSERT INTO photo_storage_operations (photo_id, target, prior_status, lease, leased_until)
            SELECT id, ?, status, ?, unixepoch() + 900 FROM photos
            WHERE id = ? AND status <> 'processing' AND visibility = ? AND (? = 'delete' OR visibility <> ?)
            ON CONFLICT(photo_id) DO UPDATE SET lease = excluded.lease, leased_until = excluded.leased_until
            WHERE photo_storage_operations.target = excluded.target AND photo_storage_operations.leased_until <= unixepoch()
        `).bind(target, lease, id, photo.visibility, target, target),
        env.DB.prepare(`
            UPDATE photos SET status = 'archived' WHERE id = ? AND EXISTS (
                SELECT 1 FROM photo_storage_operations WHERE photo_id = photos.id AND lease = ?
            )
        `).bind(id, lease),
    ]);
    if (reserved.meta.changes !== 1) {
        const pending = await env.DB.prepare('SELECT target FROM photo_storage_operations WHERE photo_id = ?').bind(id).first();
        if (!pending && photo.visibility === target) return;
        throw new AdminError(409, 'A storage operation is already pending. Retry that operation before making another change.');
    }

    async function renewLease() {
        const result = await env.DB.prepare(`
            UPDATE photo_storage_operations SET leased_until = unixepoch() + 900
            WHERE photo_id = ? AND lease = ?
        `).bind(id, lease).run();
        if (result.meta.changes !== 1) throw new AdminError(409, 'Another request resumed this operation.');
    }

    try {
        if (target !== 'delete') {
            const source = bucketFor(photo.visibility);
            const destination = bucketFor(target);
            for (const key of keys) {
                if ((await destination.head(key))?.size) continue;
                const object = await source.get(key);
                if (!object?.size) throw new AdminError(409, 'An image variant is missing from both buckets.');
                await renewLease();
                await destination.put(key, object.body, { httpMetadata: object.httpMetadata, customMetadata: object.customMetadata });
            }
            const copied = await Promise.all(keys.map((key) => destination.head(key)));
            if (copied.some((object) => !object?.size)) throw new AdminError(502, 'Could not verify the copied variants.');
            await renewLease();
            if (keys.length) await source.delete(keys);
        } else {
            await renewLease();
            if (keys.length) await Promise.all([env.PHOTOS_PUBLIC.delete(keys), env.PHOTOS_PRIVATE.delete(keys)]);
        }
        await purgePublicKeys(purge, keys);

        if (target === 'delete') {
            const result = await env.DB.prepare(`
                DELETE FROM photos WHERE id = ? AND EXISTS (
                    SELECT 1 FROM photo_storage_operations WHERE photo_id = photos.id AND lease = ?
                ) RETURNING id
            `).bind(id, lease).first();
            if (!result) throw new AdminError(409, 'Another request resumed this operation.');
        } else {
            const [result] = await env.DB.batch([
                env.DB.prepare(`
                    UPDATE photos SET visibility = ?, updated_at = CURRENT_TIMESTAMP, status = (
                        SELECT prior_status FROM photo_storage_operations WHERE photo_id = photos.id
                    ) WHERE id = ? AND EXISTS (
                        SELECT 1 FROM photo_storage_operations WHERE photo_id = photos.id AND lease = ?
                    )
                    RETURNING id
                `).bind(target, id, lease),
                env.DB.prepare('DELETE FROM photo_storage_operations WHERE photo_id = ? AND lease = ?').bind(id, lease),
            ]);
            if (result.results.length !== 1) throw new AdminError(409, 'Another request resumed this operation.');
        }
    } catch (error) {
        await env.DB.prepare('UPDATE photo_storage_operations SET lease = NULL, leased_until = 0 WHERE photo_id = ? AND lease = ?')
            .bind(id, lease).run();
        if (error instanceof AdminError) throw error;
        console.error('Photo storage operation failed.', error);
        throw new AdminError(502, 'Storage operation interrupted. Retry to finish it.');
    }
}
