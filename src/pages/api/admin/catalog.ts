import { env } from 'cloudflare:workers';
import { adminApi, AdminError, adminJson } from '../../../lib/admin/access';
import { integer, readAdminForm, requiredText } from '../../../lib/admin/input';
import type { Camera, FilmStock, Roll } from '../../../lib/admin/types';

export const prerender = false;

export const GET = adminApi(async () => {
    const [cameras, filmStocks, rolls] = await Promise.all([
        env.DB.prepare('SELECT id, manufacturer, model FROM cameras ORDER BY manufacturer, model, id').all<Camera>(),
        env.DB.prepare('SELECT id, manufacturer, name, iso FROM film_stocks ORDER BY manufacturer, name, iso, id').all<FilmStock>(),
        env.DB.prepare('SELECT id, name, camera_id, film_stock_id FROM rolls ORDER BY name, id').all<Roll>(),
    ]);
    return adminJson({ cameras: cameras.results, filmStocks: filmStocks.results, rolls: rolls.results });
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
