import type { ClipAsset, ClipVisibility } from './types';

export const validSegment = (value: string) => /^[a-zA-Z0-9_-]{1,128}$/.test(value);

export const filenames = { full: 'full.mp4', preview: 'preview.mp4', poster: 'poster.webp', first: 'first.webp' } as const;

export function clipAssetKey(id: string, version: string, asset: ClipAsset) {
    if (!validSegment(id) || !validSegment(version) || !Object.hasOwn(filenames, asset)) {
        throw new Error('Invalid clip asset.');
    }
    return `clips/${id}/${version}/${filenames[asset]}`;
}

export function publishedAsset(db: D1Database, id: string, key: string, visibility: ClipVisibility, friend: boolean) {
    if (visibility !== 'public' && !(visibility === 'private' && friend)) return null;
    const asset = assetVariant(id, key);
    if (!asset) return null;
    return db.prepare(`
        SELECT ${asset}_bytes AS bytes, ${asset}_checksum AS checksum FROM clips
        WHERE id = ? AND status = 'published' AND visibility = ? AND ${asset}_key = ?
    `).bind(id, visibility, key).first<{ bytes: number; checksum: string }>();
}

export function assetVariant(id: string, key: string) {
    const parts = key.split('/');
    if (parts.length !== 4 || parts[0] !== 'clips' || parts[1] !== id
        || !validSegment(id) || !validSegment(parts[2])) return null;
    return (Object.keys(filenames) as ClipAsset[]).find(name => filenames[name] === parts[3]) ?? null;
}

export type ClipStore = Pick<Cloudflare.Env, 'DB' | 'PUBLIC_CLIPS' | 'PRIVATE_CLIPS' | 'CLIP_CACHE_ORIGIN'>;

export function clipBucket(env: ClipStore, visibility: ClipVisibility) {
    return visibility === 'public' ? env.PUBLIC_CLIPS : env.PRIVATE_CLIPS;
}

export function mediaPath(id: string, key: string, visibility: ClipVisibility) {
    return '/' + (visibility === 'private' ? 'private-' : '') + 'clip-media/' + id + '/' + key;
}
