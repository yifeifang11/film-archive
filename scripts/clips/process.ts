import { mkdir, mkdtemp, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { firstFrame } from './first-frame.ts';
import { sha256 } from './probe.ts';
import { encode, files, verify } from './encode.ts';
import { encoding, validStart, variants, type Manifest, type Selection } from '../../src/lib/clips/selection.ts';
import type { ClipClient } from './client.ts';

export async function processSelection(source: string, selection: Selection, work: string, client?: ClipClient) {
    if (!/^[a-f0-9]{64}$/.test(selection.checksum) || !validStart(selection.startFrame,selection.durationMs) || !['public','private'].includes(selection.visibility)) {
        throw new Error('Invalid interval or missing visibility.');
    }
    const root = join(work, selection.checksum, String(selection.startFrame), encoding);
    await mkdir(root,{ recursive:true, mode:0o700 });
    const state = join(root,client?.local ? 'import.json' : client?.staging ? 'staging.json' : client ? 'upload.json' : 'local.json');
    const checkpoint = async (status: string, extra: Record<string,unknown> = {}) => {
        const temp = join(root,randomUUID() + '.tmp');
        await writeFile(temp,JSON.stringify({ selection, relativePath:selection.filename, durationMs:7000,
            encoding, status, ...extra },null,2),{ mode:0o600 });
        await rename(temp,state);
    };
    await checkpoint('pending');
    const reservation = await client?.request(selection);
    const id = reservation?.id;
    if (reservation?.status === 'existing') {
        await checkpoint('existing',{ id, storedVisibility:reservation.visibility });
        return { status:'skipped', id };
    }
    await checkpoint('processing',{ id });
    const saved = join(root,'verified.json');
    let dir: string | undefined;
    let assets: Manifest | undefined;
    try {
        const previous = JSON.parse(await readFile(saved,'utf8'));
        if (/^encode-[a-zA-Z0-9]+$/.test(previous.folder)) {
            const candidate = join(root,previous.folder);
            // Upgrade cached three-file encodes without regenerating reserved MP4 bytes.
            const upgrade = !previous.assets.first;
            if (upgrade && await sha256(join(candidate,files.full)) === previous.assets.full.checksum) {
                const temp = join(root,randomUUID() + '.tmp');
                await writeFile(temp,await firstFrame(join(candidate,files.full)));
                await rename(temp,join(candidate,files.first));
            }
            const checked = await verify(candidate,selection);
            if (upgrade) previous.assets.first = checked.first;
            if (isDeepStrictEqual(previous.assets,checked)) {
                if (upgrade) {
                    const temp = join(root,randomUUID() + '.tmp');
                    await writeFile(temp,JSON.stringify(previous,null,2));
                    await rename(temp,saved);
                }
                dir = candidate;
                assets = checked;
            }
        }
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            console.warn('Cached files failed verification. Rebuilding from the original.', String(error));
        }
    }
    if (!dir || !assets) {
        const before = await stat(source,{ bigint:true });
        dir = await mkdtemp(join(root,'encode-'));
        await encode(source,dir,selection);
        assets = await verify(dir,selection);
        const after = await stat(source,{ bigint:true });
        if (before.ino !== after.ino || before.mtimeNs !== after.mtimeNs || before.size !== after.size
            || await sha256(source) !== selection.checksum) {
            throw new Error('Source changed while encoding.');
        }
        const temp = join(root,randomUUID() + '.tmp');
        await writeFile(temp,JSON.stringify({ folder:basename(dir),assets },null,2));
        await rename(temp,saved);
    }
    await checkpoint('verified',{ id,assets });
    if (!client || !reservation) return { status:'verified',dir,assets };
    const uploaded: string[] = [];
    for (const variant of variants) {
        if (variant === 'first' && reservation.firstFrame === false) continue;
        await client.put(reservation,variant,join(dir,files[variant]),assets[variant]);
        uploaded.push(variant);
        await checkpoint('uploading',{ id,assets,uploaded });
    }
    const result = await client.request(selection,{ id:reservation.id,assets });
    await checkpoint(result.status,{ id,assets });
    return { status:result.status === 'existing' ? 'skipped' : 'draft',id,assets };
}
