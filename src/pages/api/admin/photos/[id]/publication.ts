import { env } from 'cloudflare:workers';
import { adminApi, AdminError, adminJson } from '../../../../../lib/admin/access';
import { readAdminForm } from '../../../../../lib/admin/input';
import { getPhotoStorage } from '../../../../../lib/admin/photo-storage';

export const prerender = false;

export const POST = adminApi(async ({ request, params }) => {
    const { action } = await readAdminForm(request);
    if (action !== 'publish' && action !== 'unpublish') {
        throw new AdminError(400, 'Choose publish or unpublish.');
    }

    const photo = await getPhotoStorage(params.id);
    if (!photo) throw new AdminError(404, 'Photo not found.');
    if (action === 'publish' && photo.visibility === 'private' && env.ALLOW_PRIVATE_PUBLICATION !== 'true') {
        throw new AdminError(409, 'Private publishing is disabled.');
    }
    const current = action === 'publish' ? 'draft' : 'published';
    const next = action === 'publish' ? 'published' : 'draft';
    if (photo.status === next) return adminJson({ status: next });
    if (photo.status !== current) throw new AdminError(409, 'This photo cannot change publication status yet.');

    if (action === 'publish') {
        const { small_key, medium_key, large_key } = photo;
        if (!small_key || !medium_key || !large_key) throw new AdminError(409, 'This photo is missing image variants.');
        const bucket = photo.visibility === 'private' ? env.PHOTOS_PRIVATE : env.PHOTOS_PUBLIC;
        const objects = await Promise.all([small_key, medium_key, large_key].map((key) => bucket.head(key)));
        if (objects.some((object) => !object || object.size === 0)) {
            throw new AdminError(409, 'This photo is missing image variants in R2.');
        }
        const result = await env.DB.prepare(`
            UPDATE photos SET status = 'published', published_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND visibility = ? AND status = 'draft' AND small_key = ? AND medium_key = ? AND large_key = ?
        `).bind(params.id, photo.visibility, small_key, medium_key, large_key).run();
        if (result.meta.changes !== 1) throw new AdminError(409, 'The photo changed. Refresh and try again.');
    } else {
        const result = await env.DB.prepare(`
            UPDATE photos SET status = 'draft', published_at = NULL, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND visibility = ? AND status = 'published'
        `).bind(params.id, photo.visibility).run();
        if (result.meta.changes !== 1) throw new AdminError(409, 'The photo changed. Refresh and try again.');
    }

    return adminJson({ status: next });
});
