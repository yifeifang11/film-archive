import { env } from 'cloudflare:workers';
import { adminApi, AdminError, adminJson } from '../../../../lib/admin/access';
import { optionalDate, optionalText, readAdminForm } from '../../../../lib/admin/input';
import type { BulkResult } from '../../../../lib/admin/types';

export const prerender = false;

export const PATCH = adminApi(async ({ request }) => {
    const body = await readAdminForm(request);
    const ids = body.ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > 24
        || !ids.every((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 120)
        || new Set(ids).size !== ids.length) {
        throw new AdminError(400, 'Select 1 to 24 distinct photos.');
    }

    const hasRoll = 'roll_id' in body;
    const hasDate = 'date_taken' in body;
    if (!hasRoll && !hasDate) throw new AdminError(400, 'Choose metadata to update.');
    const rollId = optionalText(body.roll_id, 'Roll ID', 120);
    const date = optionalDate(body.date_taken, 'Date taken');
    if (hasRoll && rollId && !await env.DB.prepare('SELECT id FROM rolls WHERE id = ?').bind(rollId).first()) {
        throw new AdminError(400, 'The selected roll does not exist.');
    }

    const update = env.DB.prepare(`
        UPDATE photos SET roll_id = CASE WHEN ? THEN ? ELSE roll_id END,
            date_taken = CASE WHEN ? THEN ? ELSE date_taken END, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status IN ('draft', 'published', 'archived')
            AND NOT EXISTS (SELECT 1 FROM photo_storage_operations WHERE photo_id = photos.id)
            AND ((? AND roll_id IS NOT ?) OR (? AND date_taken IS NOT ?))
        RETURNING id
    `);
    const results = await env.DB.batch(ids.map((id) =>
        update.bind(+hasRoll, rollId, +hasDate, date, id, +hasRoll, rollId, +hasDate, date),
    ));
    return adminJson({ results: results.map((result, index): BulkResult => result.results.length === 1
        ? { id: ids[index], outcome: 'updated' }
        : { id: ids[index], outcome: 'skipped', detail: 'Already up to date or unavailable for editing.' },
    ) });
});
