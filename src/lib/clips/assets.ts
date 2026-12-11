import type { ClipAsset, ClipVisibility } from './types';

const filenames = { full: 'full.mp4', preview: 'preview.mp4', poster: 'poster.webp' } as const;

export function clipAssetKey(id: string, version: string, asset: ClipAsset) {
    const segment = /^[a-zA-Z0-9_-]{1,128}$/;
    if (!segment.test(id) || !segment.test(version) || !Object.hasOwn(filenames, asset)) {
        throw new Error('Invalid clip asset.');
    }
    return `clips/${id}/${version}/${filenames[asset]}`;
}

export function publishedAsset(db: D1Database, id: string, key: string, visibility: ClipVisibility, friend: boolean) {
    if (visibility !== 'public' && !(visibility === 'private' && friend)) return null;
    const parts = key.split('/');
    if (parts.length !== 4 || parts[0] !== 'clips' || parts[1] !== id) return null;
    const asset = (Object.keys(filenames) as ClipAsset[]).find(name => filenames[name] === parts[3]);
    if (!asset || ![id, parts[2]].every(part => /^[a-zA-Z0-9_-]{1,128}$/.test(part))) return null;
    return db.prepare(`
        SELECT ${asset}_bytes AS bytes, ${asset}_checksum AS checksum FROM clips
        WHERE id = ? AND status = 'published' AND visibility = ? AND ${asset}_key = ?
    `).bind(id, visibility, key).first<{ bytes: number; checksum: string }>();
}
