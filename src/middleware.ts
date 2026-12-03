import { defineMiddleware } from 'astro:middleware';
import { friendCookie, hasFriendSession } from './lib/friends/session';

export const onRequest = defineMiddleware(async ({ cookies, locals }, next) => {
    locals.friend = await hasFriendSession(cookies.get(friendCookie)?.value);
    return next();
});
