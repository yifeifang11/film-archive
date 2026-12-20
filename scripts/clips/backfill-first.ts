import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';
import { assetVariant, clipAssetKey, clipBucket, type ClipStore } from '../../src/lib/clips/assets.ts';
import type { ClipVisibility } from '../../src/lib/clips/types.ts';
import { firstFrame } from './first-frame.ts';

type Source = {
    id: string; visibility: ClipVisibility;
    full_key: string; full_bytes: number; full_checksum: string;
};
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

async function backfill(env: ClipStore, row: Source, path: string) {
    const {id,visibility,full_key} = row;
    if (assetVariant(id,full_key) !== 'full') throw new Error('Unexpected source key.');
    const bucket = clipBucket(env,visibility);
    const source = await bucket.get(full_key);
    if (!source) throw new Error('Missing full MP4.');
    const video = new Uint8Array(await source.arrayBuffer());
    if (video.length !== row.full_bytes || digest(video) !== row.full_checksum) {
        throw new Error('Full MP4 failed verification.');
    }
    await writeFile(path,video,{mode:0o600});
    const image = await firstFrame(path);
    const checksum = digest(image);
    const key = clipAssetKey(id,full_key.split('/')[2],'first');
    // A retry can reuse an identical interrupted write, but never replace another object.
    await bucket.put(key,new Uint8Array(image),{
        onlyIf:{etagDoesNotMatch:'*'},sha256:checksum,httpMetadata:{contentType:'image/webp'},
    });
    const stored = await bucket.get(key);
    if (!stored || stored.httpMetadata?.contentType !== 'image/webp' || stored.size !== image.length
        || digest(new Uint8Array(await stored.arrayBuffer())) !== checksum) {
        throw new Error('First frame failed read-back verification.');
    }
    const result = await env.DB.prepare(`
        UPDATE clips SET first_key=?, first_bytes=?, first_checksum=?
        WHERE id=? AND visibility=? AND full_key=? AND full_checksum=? AND first_key IS NULL
        AND status IN ('draft','published','archived') AND verified_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM clip_storage_operations WHERE clip_id=clips.id)
    `).bind(key,image.length,checksum,id,visibility,full_key,row.full_checksum).run();
    if (result.meta.changes !== 1) throw new Error('Clip changed during backfill. Review before retrying.');
    return image.length;
}

if (process.argv.length !== 3 || process.argv[2] !== '--local') {
    throw new Error('Usage: node scripts/clips/backfill-first.ts --local');
}
const platform = await getPlatformProxy<Cloudflare.Env>({persist:true,remoteBindings:false});
try {
    const {results} = await platform.env.DB.prepare(`
        SELECT id,visibility,full_key,full_checksum,full_bytes FROM clips
        WHERE status IN ('draft','published','archived') AND verified_at IS NOT NULL AND first_key IS NULL
        AND NOT EXISTS (SELECT 1 FROM clip_storage_operations WHERE clip_id=clips.id)
        ORDER BY id
    `).all<Source>();
    const dir = await mkdtemp(join(tmpdir(),'clip-first-'));
    try {
        let bytes = 0;
        for (const row of results) {
            console.log('Local clip',row.id);
            bytes += await backfill(platform.env,row,join(dir,'full.mp4'));
        }
        console.log('Verified',results.length,'new local first frames,',bytes,'bytes.');
    } finally { await rm(dir,{recursive:true,force:true}); }
} finally { await platform.dispose(); }
