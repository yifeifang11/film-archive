import { env } from 'cloudflare:workers';
import { adminApi, AdminError, adminJson } from '../../../lib/admin/access';
import { integer, readAdminForm, requiredText } from '../../../lib/admin/input';
import type { Camera, FilmStock, Roll } from '../../../lib/admin/types';

export const prerender = false;

export const GET = adminApi(async () => {
    const [cameras, filmStocks, rolls, people] = await Promise.all([
        env.DB.prepare('SELECT id, manufacturer, model FROM cameras ORDER BY manufacturer, model, id').all<Camera>(),
        env.DB.prepare('SELECT id, manufacturer, name, iso FROM film_stocks ORDER BY manufacturer, name, iso, id').all<FilmStock>(),
        env.DB.prepare('SELECT id, name, camera_id, film_stock_id FROM rolls ORDER BY name, id').all<Roll>(),
        env.DB.prepare('SELECT full_name FROM people ORDER BY normalized_name').all<{ full_name: string }>(),
    ]);
    return adminJson({ cameras: cameras.results, filmStocks: filmStocks.results, rolls: rolls.results,
        people: people.results.map(({ full_name }) => full_name) });
});

export const POST = adminApi(async ({ request }) => {
    const body = await readAdminForm(request);
    const id = crypto.randomUUID();

    switch (body.kind) {
        case 'camera':
            await env.DB.prepare('INSERT INTO cameras (id, manufacturer, model) VALUES (?, ?, ?)')
                .bind(id, requiredText(body.manufacturer, 'Manufacturer'), requiredText(body.model, 'Model')).run();
            break;
        case 'film':
            await env.DB.prepare('INSERT INTO film_stocks (id, manufacturer, name, iso, format, type) VALUES (?, ?, ?, ?, ?, ?)')
                .bind(id, requiredText(body.manufacturer, 'Manufacturer'), requiredText(body.name, 'Film name'),
                    integer(body.iso, 'ISO', 1), requiredText(body.format, 'Format'), requiredText(body.type, 'Film type')).run();
            break;
        case 'roll': {
            const camera = requiredText(body.camera_id, 'Camera');
            const film = requiredText(body.film_stock_id, 'Film stock');
            const result = await env.DB.prepare(`
                INSERT INTO rolls (id, name, camera_id, film_stock_id)
                SELECT ?, ?, cameras.id, film_stocks.id FROM cameras CROSS JOIN film_stocks
                WHERE cameras.id = ? AND film_stocks.id = ?
            `).bind(id, requiredText(body.name, 'Roll name'), camera, film).run();
            if (result.meta.changes !== 1) throw new AdminError(400, 'Select an existing camera and film stock.');
            break;
        }
        default:
            throw new AdminError(400, 'Choose a camera, film stock, or roll.');
    }
    return adminJson({ id }, 201);
});

export const PATCH = adminApi(async ({ request }) => {
    const body = await readAdminForm(request);
    if (body.kind !== 'roll') throw new AdminError(400, 'Choose a roll.');
    const id = requiredText(body.id, 'Roll');
    const camera = requiredText(body.camera_id, 'Camera');
    const updated = await env.DB.prepare(`
        UPDATE rolls SET camera_id = ?
        WHERE id = ? AND EXISTS (SELECT 1 FROM cameras WHERE id = ?)
        RETURNING id
    `).bind(camera, id, camera).first();
    if (!updated) throw new AdminError(404, 'The roll or camera no longer exists.');
    return adminJson({ id });
});

export const DELETE = adminApi(async ({ request }) => {
    const body = await readAdminForm(request);
    if (body.kind !== 'camera' && body.kind !== 'roll') throw new AdminError(400, 'Choose a camera or roll.');
    const id = requiredText(body.id, body.kind === 'camera' ? 'Camera' : 'Roll');
    if (body.kind === 'roll') {
        const deleted = await env.DB.prepare('DELETE FROM rolls WHERE id = ? RETURNING id').bind(id).first();
        if (!deleted) throw new AdminError(404, 'Roll not found.');
    } else {
        const deleted = await env.DB.prepare(`
            DELETE FROM cameras WHERE id = ?
            AND NOT EXISTS (SELECT 1 FROM rolls WHERE camera_id = cameras.id)
            AND NOT EXISTS (SELECT 1 FROM clips WHERE camera_id = cameras.id)
            RETURNING id
        `).bind(id).first();
        if (!deleted) {
            if (await env.DB.prepare('SELECT id FROM cameras WHERE id = ?').bind(id).first()) {
                throw new AdminError(409, 'Reassign the rolls or clips using this camera before deleting it.');
            }
            throw new AdminError(404, 'Camera not found.');
        }
    }
    return adminJson({ id });
});
