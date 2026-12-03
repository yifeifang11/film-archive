import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { friendCookie, friendCookieOptions } from '../../../lib/friends/session';

export const prerender = false;

export const POST: APIRoute = ({ request, url, cookies }) => {
    const headers = { 'Cache-Control': 'private, no-store' };
    if (env.ADMIN_HOSTNAME) return new Response('Not found.', { status: 404, headers });
    if (request.headers.get('Origin') !== url.origin) return new Response('Forbidden.', { status: 403, headers });
    cookies.delete(friendCookie, friendCookieOptions);
    return new Response(null, { status: 303, headers: { ...headers, Location: '/gallery' } });
};
