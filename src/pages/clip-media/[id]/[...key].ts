import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { visitorMedia } from '../../../lib/clips/media';

export const prerender = false;
export const GET: APIRoute = ({ request, params, locals }) =>
    visitorMedia(env, request, params.id ?? '', params.key ?? '', 'public', locals.friend, {
        open: () => caches.open('published-clip-assets-v1'),
        waitUntil: task => locals.cfContext.waitUntil(task),
    });
export const HEAD = GET;
