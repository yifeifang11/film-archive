import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { isPublicWorker } from '../../lib/gallery/photos';
import { sampleTrail } from '../../lib/gallery/trail-media';
import { imageUrl } from '../../lib/gallery/images';
import { mediaPath } from '../../lib/clips/assets';

export const prerender = false;

export type TrailItem = { kind: 'photo' | 'clip'; id: string; src: string; preview?: string };

export const GET: APIRoute = async () => {
    if (!isPublicWorker()) return new Response(null, { status: 404 });

    const rows = await sampleTrail(env.DB);
    const items: TrailItem[] = rows.map(({kind, id, cover, preview}) =>
        kind === 'photo'
            ? { kind, id, src: imageUrl({id, visibility: 'public'}, cover) }
            : { kind, id, src: mediaPath(id, cover, 'public'), preview: mediaPath(id, preview, 'public') });
    return Response.json(items, { headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
};
