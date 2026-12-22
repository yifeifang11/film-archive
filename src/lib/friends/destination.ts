import { env } from 'cloudflare:workers';
import { friendAccessEnabled } from './session';

type Kind = 'photo' | 'clip';

function destination(kind: Kind, id: string | null) {
    if (!id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return null;
    return { query: `${kind}=${id}`, path: `/${kind}s/${id}` };
}

// Only reconstruct local detail paths. Never redirect to a URL supplied by the visitor.
export function friendDestination(params: URLSearchParams) {
    return destination('photo', params.get('photo')) ?? destination('clip', params.get('clip'));
}

export async function unavailableDetail(kind: Kind, id: string | undefined, friend: boolean) {
    const target = destination(kind, id ?? null);
    const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' };
    if (target && !friend && friendAccessEnabled()) {
        const table = kind === 'photo' ? 'photos' : 'clips';
        const exists = await env.DB.prepare(`
            SELECT 1 FROM ${table} WHERE id = ? AND status = 'published' AND visibility = 'private'
        `).bind(id).first();
        if (exists) return new Response(null, {
            status: 302, headers: { ...headers, Location: '/friends?' + target.query },
        });
    }
    return new Response('Not found.', { status: 404, headers });
}
