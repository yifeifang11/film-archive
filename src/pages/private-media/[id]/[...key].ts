import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';

export const prerender = false;

const headers = {
    'Cache-Control': 'private, no-store',
    'X-Robots-Tag': 'noindex',
    'X-Content-Type-Options': 'nosniff',
};

function notFound() {
    return new Response('Not found.', { status: 404, headers });
}

export const GET: APIRoute = async ({ locals, params }) => {
    const { id, key } = params;
    if (!locals.friend || !id || !key) return notFound();
    const photo = await env.DB.prepare(`
        SELECT id FROM photos WHERE id = ? AND status = 'published' AND visibility = 'private'
        AND ? IN (small_key, medium_key, large_key)
    `).bind(id, key).first();
    if (!photo) return notFound();

    const object = await env.PHOTOS_PRIVATE.get(key);
    if (!object || object.size === 0) return notFound();
    return new Response(object.body, {
        headers: { ...headers, 'Content-Type': 'image/webp', 'Content-Length': String(object.size) },
    });
};
