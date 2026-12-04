import { env } from 'cloudflare:workers';
import { adminApi, AdminError, adminHeaders } from '../../../../../lib/admin/access';
import { getPhotoStorage } from '../../../../../lib/admin/photo-storage';

export const prerender = false;

export const GET = adminApi(async ({ params, url }) => {
    const size = url.searchParams.get('size') ?? 'medium';
    if (size !== 'small' && size !== 'medium') throw new AdminError(400, 'Unknown preview size.');

    const photo = await getPhotoStorage(params.id);
    if (!photo || photo.storage_action || !['draft', 'published', 'archived'].includes(photo.status)) {
        throw new AdminError(404, 'Preview not found.');
    }
    const key = size === 'small' ? photo.small_key : photo.medium_key;
    const bucket = photo.visibility === 'private' ? env.PHOTOS_PRIVATE : env.PHOTOS_PUBLIC;
    const object = key ? await bucket.get(key) : null;
    if (!object || object.size === 0) throw new AdminError(404, 'Preview not found.');

    return new Response(object.body, {
        headers: {
            ...adminHeaders,
            'Content-Type': 'image/webp',
            'Content-Length': String(object.size),
        },
    });
});
