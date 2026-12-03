import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { createRemoteJWKSet, jwtVerify } from 'jose';

export const adminHeaders = {
    'Cache-Control': 'private, no-store',
    'X-Robots-Tag': 'noindex',
    'X-Content-Type-Options': 'nosniff',
};

let keys: ReturnType<typeof createRemoteJWKSet> | undefined;
let keysIssuer: string | undefined;

function isLocalAdmin(url: URL) {
    return import.meta.env.DEV && env.ADMIN_LOCAL_DEV === 'true'
        && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
}

export function isAdminHost(url: URL) {
    return isLocalAdmin(url) || Boolean(env.ADMIN_HOSTNAME && url.hostname === env.ADMIN_HOSTNAME);
}

export async function hasAdminAccess(request: Request) {
    const url = new URL(request.url);
    if (!isAdminHost(url)) return false;
    if (isLocalAdmin(url)) return true;

    const issuer = env.CF_ACCESS_TEAM_DOMAIN?.trim().replace(/\/$/, '');
    const aud = env.CF_ACCESS_AUD?.trim();
    const token = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!issuer || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) || !aud || !token) return false;

    try {
        if (!keys || keysIssuer !== issuer) {
            keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer));
            keysIssuer = issuer;
        }
        const { payload } = await jwtVerify(token, keys, {
            issuer,
            audience: aud,
            algorithms: ['RS256'],
            requiredClaims: ['exp', 'sub', 'email'],
        });
        return typeof payload.email === 'string' && payload.email.length > 0;
    } catch {
        return false;
    }
}

export class AdminError extends Error {
    constructor(public readonly status: number, message: string) {
        super(message);
    }
}

export function adminJson(body: unknown, status = 200) {
    return Response.json(body, { status, headers: adminHeaders });
}

export function adminApi(handler: APIRoute): APIRoute {
    return async (context) => {
        const { request, url } = context;
        if (!isAdminHost(url)) return adminJson({ error: 'Not found.' }, 404);
        if (!await hasAdminAccess(request)) return adminJson({ error: 'Access denied.' }, 403);
        if (request.method !== 'GET' && request.headers.get('Origin') !== url.origin) {
            return adminJson({ error: 'Invalid request origin.' }, 403);
        }

        try {
            return await handler(context);
        } catch (error) {
            if (error instanceof AdminError) return adminJson({ error: error.message }, error.status);
            console.error('Admin request failed.', error);
            return adminJson({ error: 'The archive could not complete this request.' }, 500);
        }
    };
}
