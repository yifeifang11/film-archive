import { env } from 'cloudflare:workers';
import { SignJWT, jwtVerify } from 'jose';
import { decodeHex, parsePasswordHash } from './password';

export const friendCookie = '__Host-film_archive_friend';
export const friendSessionAge = 7 * 24 * 60 * 60;
export const friendCookieOptions = { path: '/', httpOnly: true, secure: true, sameSite: 'lax' } as const;
const audience = 'film-archive-friends';
const encoder = new TextEncoder();

export function friendAccessEnabled() {
    return !env.ADMIN_HOSTNAME && Boolean(
        env.FRIEND_LOGIN_LIMIT && parsePasswordHash(env.FRIEND_PASSWORD_HASH)
        && env.SESSION_SECRET?.length === 64 && /^[0-9a-f]{64}$/i.test(env.SESSION_SECRET),
    );
}

async function sessionKey() {
    // Bind sessions to both settings so changing either one revokes old cookies.
    const secret = await crypto.subtle.importKey(
        'raw', decodeHex(env.SESSION_SECRET!), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
    );
    return new Uint8Array(await crypto.subtle.sign('HMAC', secret, encoder.encode(env.FRIEND_PASSWORD_HASH!)));
}

export async function createFriendSession() {
    return new SignJWT({})
        .setProtectedHeader({ alg: 'HS256' })
        .setAudience(audience)
        .setIssuedAt()
        .setExpirationTime(Math.floor(Date.now() / 1000) + friendSessionAge)
        .sign(await sessionKey());
}

export async function hasFriendSession(token: string | undefined) {
    if (!token || token.length > 1024 || !friendAccessEnabled()) return false;
    try {
        await jwtVerify(token, await sessionKey(), {
            audience,
            algorithms: ['HS256'],
            requiredClaims: ['iat', 'exp'],
            maxTokenAge: friendSessionAge,
        });
        return true;
    } catch {
        return false;
    }
}
