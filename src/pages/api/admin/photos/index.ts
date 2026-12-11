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
            title, description, date_taken, frame_number, roll_id, roll_thumbnail, uploaded_at, target AS storage_action,
            (SELECT json_group_array(full_name ORDER BY normalized_name)
                FROM photo_people JOIN people ON people.id = person_id
                WHERE photo_people.photo_id = photos.id) AS people_json
        FROM photos LEFT JOIN photo_storage_operations ON photo_storage_operations.photo_id = photos.id
        WHERE coalesce(prior_status, photos.status) = ?
        ORDER BY uploaded_at DESC, id DESC LIMIT ? OFFSET ?
    `).bind(status, pageSize + 1, (page - 1) * pageSize).all<Omit<AdminPhoto, 'people'> & { people_json: string }>();

    const photos = results.slice(0, pageSize).map(({ people_json, ...photo }) => ({
        ...photo, people: JSON.parse(people_json) as string[],
    }));
    return adminJson({ photos, hasNext: results.length > pageSize });
});
