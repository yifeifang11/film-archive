import { AdminError } from '../admin/error.ts';
import { mediaPath } from './assets.ts';
import type { LifecycleEnv } from './publication.ts';

export function purgeUrls(origin: string | undefined, id: string, keys: string[]) {
    if (!origin) return [];
    const paths = [...keys.map(key => mediaPath(id,key,'public')), '/clips/' + id, '/clips', '/sitemap.xml'];
    return paths.map(path => origin + path);
}

export async function purgeClipUrls(env: LifecycleEnv, files: string[], send: typeof fetch = fetch) {
    if (!files.length) return;
    const origin = env.CLIP_CACHE_ORIGIN;
    const zone = env.CLIP_PURGE_ZONE_ID;
    const token = env.CLIP_PURGE_TOKEN;
    if (!origin || !origin.startsWith('https://') || URL.parse(origin)?.origin !== origin
        || !zone || !/^[a-f0-9]{32}$/i.test(zone) || !token || files.some(url => !url.startsWith(origin + '/'))) {
        throw new AdminError(409,'Check the clip cache origin and admin purge credentials. Retry the pending operation.');
    }
    const result = await send(`https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache`, {
        method:'POST', headers:{ Authorization:'Bearer ' + token, 'Content-Type':'application/json' },
        body:JSON.stringify({files}), signal:AbortSignal.timeout(15000),
    });
    const body = await result.json().catch(() => null) as { success?: boolean } | null;
    if (!result.ok || body?.success !== true) throw new AdminError(502,'Clip cache purge failed. Retry the pending operation.');
}
