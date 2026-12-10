import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { isPublicVariant, isPublicWorker } from '../../../lib/gallery/photos';

export const prerender = false;

const browserCache = 'public, max-age=86400';
const edgeCache = 'public, max-age=2592000';

function notFound() {
    return new Response('Not found.', { status: 404, headers: { 'Cache-Control': 'no-store' } });
}

export const GET: APIRoute = async ({ params, request, locals }) => {
    const { id, key } = params;
    if (!isPublicWorker() || !id || !key || !await isPublicVariant(id, key)) return notFound();

    // Check current publication before retrieving a cached response.
    const url = new URL(request.url);
    url.search = '';
    const cacheKey = new Request(url);
    const cache = await caches.open('published-photo-variants').catch(() => undefined);
    const cached = await cache?.match(cacheKey).catch(() => undefined);
    const object = cached ? null : await env.PHOTOS_PUBLIC.get(key);
    if (!cached && (!object || object.size === 0)) return notFound();

    const headers = new Headers(cached?.headers ?? {
        'Content-Type': 'image/webp',
        'Content-Length': String(object?.size),
        'X-Content-Type-Options': 'nosniff',
        ETag: object?.httpEtag ?? '',
    });
    headers.set('Cache-Control', browserCache);
    headers.set('X-Robots-Tag', 'noindex');

    const etag = headers.get('ETag');
    const conditions = request.headers.get('If-None-Match')?.split(',') ?? [];
    if (etag && conditions.some((value) => {
        const tag = value.trim().replace(/^W\//, '');
        return tag === '*' || tag === etag;
    })) {
        await (cached?.body ?? object?.body)?.cancel();
        headers.delete('Content-Length');
        return new Response(null, { status: 304, headers });
    }

    const response = new Response(cached?.body ?? object?.body, { headers });
    if (cache && !cached && request.method === 'GET') {
        const cachedResponse = response.clone();
        cachedResponse.headers.set('Cache-Control', edgeCache);
        locals.cfContext.waitUntil(cache.put(cacheKey, cachedResponse).catch(() => undefined));
    }
    return response;
};
