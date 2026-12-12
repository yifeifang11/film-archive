import { assetVariant, clipBucket, mediaPath, publishedAsset, validSegment, type ClipStore } from './assets.ts';
import { mime, variants } from './selection.ts';
import { byteRange, precondition } from './ranges.ts';
import type { ClipAsset, ClipVisibility } from './types';

const restricted = {
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex',
};
const missing = () => new Response(null, { status: 404, headers: restricted });

type Asset = { visibility: ClipVisibility; key: string; bytes: number; checksum: string };
type Edge = { open: () => Promise<Cache>; waitUntil: (task: Promise<unknown>) => void };

export async function visitorMedia(env: ClipStore & { ADMIN_HOSTNAME?: string }, request: Request,
    id: string, key: string, visibility: ClipVisibility, friend: boolean, edge?: Edge) {
    if (env.ADMIN_HOSTNAME || !id || !key) return missing();
    const variant = assetVariant(id,key);
    if (!variant) return missing();
    const asset = await publishedAsset(env.DB,id,key,visibility,friend);
    if (!asset) return missing();
    const publicPath = visibility === 'public' ? mediaPath(id,key,visibility) : undefined;
    return deliver(env,request,{ ...asset, visibility, key },variant,publicPath,edge);
}

// Only called from the Access-protected endpoint. Never take a key from the preview request.
export async function adminPreview(env: ClipStore, request: Request, id: string, variant: string) {
    const asset = variants.find(v => v === variant);
    if (!validSegment(id) || !asset) return missing();
    const row = await env.DB.prepare(`
        SELECT visibility, ${asset}_key AS key, ${asset}_bytes AS bytes, ${asset}_checksum AS checksum
        FROM clips WHERE id = ? AND status IN ('draft','published','archived') AND verified_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM clip_storage_operations WHERE clip_id = clips.id AND target <> 'poster')
    `).bind(id).first<Asset>();
    if (!row?.key || assetVariant(id,row.key) !== asset) return missing();
    return deliver(env,request,row,asset);
}

async function deliver(env: ClipStore, request: Request, asset: Asset, variant: ClipAsset,
    publicPath?: string, edge?: Edge) {
    const { bytes, checksum, key, visibility } = asset;
    if (!Number.isSafeInteger(bytes) || bytes <= 0 || !checksum) return missing();
    const etag = '"' + checksum + '"';
    const headers = new Headers(restricted);
    headers.set('ETag',etag);
    headers.set('Accept-Ranges','bytes');
    headers.set('Content-Type',mime[variant]);
    const condition = precondition(request.headers,etag);
    const range = byteRange(request.headers,bytes,etag);
    const bucket = clipBucket(env,visibility);
    const head = request.method === 'HEAD';
    if (condition || head || range === 'invalid') {
        const object = await bucket.head(key);
        if (object?.size !== bytes || object.httpMetadata?.contentType !== mime[variant]) return missing();
    }
    if (condition) return new Response(null,{status:condition,headers});
    if (range === 'invalid') {
        headers.set('Content-Range','bytes */' + bytes);
        headers.set('Content-Length','0');
        return new Response(null,{status:416,headers});
    }
    headers.set('Content-Length',String(range?.length ?? bytes));
    if (range) headers.set('Content-Range',`bytes ${range.offset}-${range.offset + range.length - 1}/${bytes}`);
    if (publicPath) {
        // Browser caching is separate from the explicit Worker cache.
        headers.set('Cache-Control','public, max-age=86400');
        headers.set('CDN-Cache-Control','no-store');
        headers.set('Cloudflare-CDN-Cache-Control','no-store');
    }
    const init = { status:range ? 206 : 200, headers };
    if (head) return new Response(null,init);

    // Only complete public GETs on the configured canonical host can use the edge cache.
    const cacheKey = publicPath && env.CLIP_CACHE_ORIGIN && new URL(request.url).origin === env.CLIP_CACHE_ORIGIN
        && !request.headers.has('Range') ? new Request(env.CLIP_CACHE_ORIGIN + publicPath) : undefined;
    const cache = cacheKey && edge ? await edge.open().catch(() => undefined) : undefined;
    if (cache && cacheKey) {
        const hit = await cache.match(cacheKey).catch(() => undefined);
        if (hit?.status === 200 && hit.body && hit.headers.get('ETag') === etag
            && hit.headers.get('Content-Length') === String(bytes) && !hit.headers.has('Content-Range')) {
            return new Response(hit.body,init);
        }
        await hit?.body?.cancel();
    }
    const object = await bucket.get(key,range ? { range } : {});
    if (!object || object.size !== bytes || object.httpMetadata?.contentType !== mime[variant]) {
        await object?.body.cancel();
        return missing();
    }
    const response = new Response(object.body,init);
    if (edge && cache && cacheKey) {
        const stored = response.clone();
        stored.headers.delete('Cloudflare-CDN-Cache-Control');
        stored.headers.delete('CDN-Cache-Control');
        stored.headers.set('Cache-Control','public, max-age=2592000');
        edge.waitUntil(cache.put(cacheKey,stored).catch(() => undefined));
    }
    return response;
}
