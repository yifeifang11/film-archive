import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { friendDestination } from '../../../lib/friends/destination';
import { verifyPassword } from '../../../lib/friends/password';
import { createFriendSession, friendAccessEnabled, friendCookie, friendCookieOptions, friendSessionAge } from '../../../lib/friends/session';

export const prerender = false;

async function readPassword(request: Request) {
    const reader = request.body?.getReader();
    if (!reader) return '';
    const decoder = new TextDecoder();
    let data = '';
    let length = 0;
    try {
        for (;;) {
            const chunk = await reader.read();
            if (chunk.done) return new URLSearchParams(data + decoder.decode()).get('password') ?? '';
            length += chunk.value.byteLength;
            if (length > 2048) {
                await reader.cancel();
                return '';
            }
            data += decoder.decode(chunk.value, { stream: true });
        }
    } finally {
        reader.releaseLock();
    }
}

export const POST: APIRoute = async ({ request, url, cookies }) => {
    const headers = { 'Cache-Control': 'private, no-store' };
    if (!friendAccessEnabled()) return new Response('Not found.', { status: 404, headers });
    if (request.headers.get('Origin') !== url.origin) return new Response('Forbidden.', { status: 403, headers });
    if (request.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded') {
        return new Response('Unsupported content type.', { status: 415, headers });
    }

    const target = friendDestination(url.searchParams);
    const retry = (error: string) => '/friends?error=' + error + (target ? '&' + target.query : '');
    const key = request.headers.get('CF-Connecting-IP') ?? 'unknown-ip';
    const limited = await env.FRIEND_LOGIN_LIMIT!.limit({ key }).catch(() => null);
    if (!limited) return new Response('Sign-in unavailable.', { status: 503, headers });
    if (!limited.success) {
        return new Response(null, { status: 303, headers: { ...headers, Location: retry('limited') } });
    }

    const password = await readPassword(request).catch(() => '');
    if (!await verifyPassword(password, env.FRIEND_PASSWORD_HASH)) {
        return new Response(null, { status: 303, headers: { ...headers, Location: retry('password') } });
    }

    cookies.set(friendCookie, await createFriendSession(), { ...friendCookieOptions, maxAge: friendSessionAge });
    return new Response(null, { status: 303, headers: { ...headers, Location: target?.path ?? '/gallery' } });
};
