import { env } from 'cloudflare:workers';
import { adminApi, AdminError, adminJson } from '../../../../../lib/admin/access';
import { integer, optionalDate, optionalText, readAdminForm } from '../../../../../lib/admin/input';
import { runStorageOperation } from '../../../../../lib/admin/storage-operations';

export const prerender = false;

const editablePhoto = `status IN ('draft', 'published')
    AND NOT EXISTS (SELECT 1 FROM photo_storage_operations WHERE photo_id = photos.id)`;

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

    const update = env.DB.prepare(`
        UPDATE photos SET title = CASE WHEN ? THEN ? ELSE title END,
            description = ?, date_taken = ?, frame_number = ?, roll_id = ?,
            roll_thumbnail = COALESCE(?, roll_thumbnail),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND ${editablePhoto}
        RETURNING id
    `).bind('title' in body ? 1 : 0, title, description, dateTaken, frameNumber, rollId,
        typeof body.roll_thumbnail === 'boolean' ? Number(body.roll_thumbnail) : null, params.id);

    const statements = [update];
    if ('people' in body) {
        if (!Array.isArray(body.people) || body.people.length > 100) {
            throw new AdminError(400, 'Provide up to 100 people per photo.');
        }
        const people = new Map<string, { id: string; name: string; normalized: string }>();
        for (const value of body.people) {
            const name = optionalText(value, 'Full name', 160)?.replace(/\s+/g, ' ');
            if (!name?.includes(' ')) throw new AdminError(400, 'Enter a first and last name for each person.');
            const normalized = name.normalize('NFKC').toLowerCase();
            people.set(normalized, { id: crypto.randomUUID(), name, normalized });
        }
        const names = JSON.stringify([...people.values()]);
        const photoExists = `EXISTS (SELECT 1 FROM photos WHERE id = ? AND ${editablePhoto})`;
        statements.push(
            env.DB.prepare(`
                INSERT INTO people (id, full_name, normalized_name)
                SELECT value->>'id', value->>'name', value->>'normalized' FROM json_each(?)
                WHERE ${photoExists}
                ON CONFLICT(normalized_name) DO NOTHING
            `).bind(names, params.id),
            env.DB.prepare(`
                DELETE FROM photo_people WHERE photo_id = ? AND ${photoExists}
            `).bind(params.id, params.id),
            env.DB.prepare(`
                INSERT INTO photo_people (photo_id, person_id)
                SELECT ?, people.id FROM json_each(?)
                JOIN people ON people.normalized_name = value->>'normalized'
                WHERE ${photoExists}
            `).bind(params.id, names, params.id),
        );
    }

    const [result] = await env.DB.batch(statements);
    if (!result.results.length) throw new AdminError(404, 'Editable photo not found.');
    return adminJson({ id: params.id });
});

export const DELETE = adminApi(async ({ params }) => {
    if (!params.id) throw new AdminError(404, 'Photo not found.');
    await runStorageOperation(params.id, 'delete');
    return adminJson({ deleted: true });
});
