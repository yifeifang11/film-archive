import { env } from 'cloudflare:workers';
import { adminApi, AdminError, adminJson } from '../../../../lib/admin/access';
import type { AdminPhoto } from '../../../../lib/admin/types';

export const prerender = false;

const pageSize = 24;

export const GET = adminApi(async ({ url }) => {
    const status = url.searchParams.get('status') ?? 'draft';
    const page = Number(url.searchParams.get('page') ?? '1');
    if (!['draft', 'published', 'processing', 'failed', 'archived'].includes(status)
        || !Number.isSafeInteger(page) || page < 1 || page > 1_000_000) {
        throw new AdminError(400, 'Invalid photo filter.');
    }

    const { results } = await env.DB.prepare(`
        SELECT id, visibility, coalesce(prior_status, photos.status) AS status,
            title, description, date_taken, frame_number, roll_id, roll_thumbnail, uploaded_at, target AS storage_action
        FROM photos LEFT JOIN photo_storage_operations ON photo_id = photos.id
        WHERE coalesce(prior_status, photos.status) = ?
        ORDER BY uploaded_at DESC, id DESC LIMIT ? OFFSET ?
    `).bind(status, pageSize + 1, (page - 1) * pageSize).all<AdminPhoto>();

    return adminJson({ photos: results.slice(0, pageSize), hasNext: results.length > pageSize });
});
