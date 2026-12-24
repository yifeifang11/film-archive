import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { isPublicWorker } from '../lib/gallery/photos';
import { archiveOrigin } from '../lib/gallery/seo';

export const prerender = false;

export const GET: APIRoute = async ({ locals }) => {
    const headers = { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' };
    if (!isPublicWorker()) return new Response(null, { status: 404, headers });

    // Consult D1 before reusing an edge copy so publication changes invalidate every location.
    const revision = await env.DB.prepare('SELECT revision FROM public_sitemap_revision WHERE id = 1').first<number>('revision');
    if (revision === null) return new Response(null, { status: 503, headers });
    const cache = await caches.open('public-archive-sitemap-v4').catch(() => undefined);
    const cacheKey = new Request(`${archiveOrigin}/sitemap.xml?revision=${revision}`);
    const cached = await cache?.match(cacheKey).catch(() => undefined);
    if (cached) return new Response(cached.body, { headers });

    const { results } = await env.DB.prepare(`
        SELECT id, roll_id, 'photos' AS section FROM photos
        WHERE status = 'published' AND visibility = 'public'
        UNION ALL
        SELECT id, NULL, 'clips' FROM clips
        WHERE status = 'published' AND visibility = 'public'
        ORDER BY section, id
    `).all<{ section: 'photos' | 'clips'; id: string; roll_id: string | null }>();
    const paths = new Set(['/', '/rolls', '/gallery', '/clips', '/calendar', '/about']);
    for (const { id, roll_id, section } of results) {
        paths.add(`/${section}/${encodeURIComponent(id)}`);
        if (roll_id !== null) paths.add(`/rolls/${encodeURIComponent(roll_id)}`);
    }
    const urls = Array.from(paths, (path) => `  <url><loc>${archiveOrigin}${path}</loc></url>`).join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;

    if (cache) {
        const stored = new Response(xml, { headers: { ...headers, 'Cache-Control': 'public, max-age=86400' } });
        locals.cfContext.waitUntil(cache.put(cacheKey, stored).catch(() => undefined));
    }
    return new Response(xml, { headers });
};
