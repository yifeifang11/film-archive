import { env } from 'cloudflare:workers';
import { adminApi, AdminError, adminJson } from '../../../../../lib/admin/access';
import { integer, optionalDate, optionalText, readAdminForm } from '../../../../../lib/admin/input';
import { runStorageOperation } from '../../../../../lib/admin/storage-operations';

export const prerender = false;

export const PATCH = adminApi(async ({ request, params }) => {
    const body = await readAdminForm(request);
    for (const field of ['description', 'date_taken', 'frame_number', 'roll_id']) {
        if (!(field in body)) throw new AdminError(400, `Missing field: ${field}.`);
    }
    const title = optionalText(body.title, 'Title', 160);
    const description = optionalText(body.description, 'Description', 4000);
    const dateTaken = optionalDate(body.date_taken, 'Date taken');
    const frameNumber = typeof body.frame_number === 'number'
        ? String(integer(body.frame_number, 'Frame number', 0))
        : optionalText(body.frame_number, 'Frame number', 16)?.toUpperCase() ?? null;
    if (frameNumber !== null && !/^(X|\d+)$/.test(frameNumber)) {
        throw new AdminError(400, 'Frame number must be X or contain only digits.');
    }
    const rollId = optionalText(body.roll_id, 'Roll ID', 120);
    if ('roll_thumbnail' in body && typeof body.roll_thumbnail !== 'boolean') {
        throw new AdminError(400, 'Choose whether to use this photo as a roll thumbnail.');
    }
    if (rollId && !await env.DB.prepare('SELECT id FROM rolls WHERE id = ?').bind(rollId).first()) {
        throw new AdminError(400, 'The selected roll does not exist.');
    }

    const result = await env.DB.prepare(`
        UPDATE photos SET title = CASE WHEN ? THEN ? ELSE title END,
            description = ?, date_taken = ?, frame_number = ?, roll_id = ?,
            roll_thumbnail = COALESCE(?, roll_thumbnail),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status IN ('draft', 'published')
            AND NOT EXISTS (SELECT 1 FROM photo_storage_operations WHERE photo_id = photos.id)
        RETURNING id
    `).bind('title' in body ? 1 : 0, title, description, dateTaken, frameNumber, rollId,
        typeof body.roll_thumbnail === 'boolean' ? Number(body.roll_thumbnail) : null, params.id).first();

    if (!result) throw new AdminError(404, 'Editable photo not found.');
    return adminJson({ id: params.id });
});

export const DELETE = adminApi(async ({ params }) => {
    if (!params.id) throw new AdminError(404, 'Photo not found.');
    await runStorageOperation(params.id, 'delete');
    return adminJson({ deleted: true });
});
