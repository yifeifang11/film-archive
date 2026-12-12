import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { captureTime, validStart, type Selection } from '../../../src/lib/clips/selection.ts';
import type { ClipClient } from '../client.ts';
import { processSelection } from '../process.ts';
import { discover, hash, SelectorError } from './sources.ts';

type Item = {
    id: string;
    file: string;
    relativePath: string;
    selection: Selection;
    durationMs: 7000;
    status: 'pending' | 'verified' | 'failed' | 'imported' | 'draft' | 'skipped';
    clipId?: string;
};

type Sources = Awaited<ReturnType<typeof discover>>;


export async function createQueue(sources: Sources, work: string, allowPush: boolean, allowLocal = false) {
    const complete = (item: Item) => item.status === 'draft' || item.status === 'skipped'
        || (allowLocal && item.status === 'imported');
    const directory = join(work,'queues');
    const path = join(directory,hash(sources.root) + '.json');
    await mkdir(directory,{ recursive:true, mode:0o700 });
    const data = await readFile(path,'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return '[]';
    });
    let items: Item[] = JSON.parse(data);
    let revision = randomUUID();
    let review: string | undefined;
    let active = '';
    let busy = false;
    let message = '';

    function state() {
        return { revision, busy, active, message, allowPush, allowLocal, items:items.map(item => ({
            id:item.id, file:item.file, name:item.relativePath, status:item.status,
            startFrame:item.selection.startFrame, visibility:item.selection.visibility,
            camera:item.selection.model ?? item.selection.make, capture:captureTime(item.selection),
        })) };
    }

    async function save(next: Item[]) {
        const temp = path + '.' + randomUUID();
        await writeFile(temp,JSON.stringify(next,null,2),{ mode:0o600 });
        await rename(temp,path);
        items = next;
        revision = randomUUID();
        review = undefined;
    }

    async function check(item: Item, refresh: boolean) {
        const source = await sources.inspect(item.file,refresh);
        if (source.metadata.checksum !== item.selection.checksum || source.name !== item.relativePath
            || !validStart(item.selection.startFrame,source.metadata.durationMs)) {
            throw new SelectorError('Recording changed. Remove the old selection and select it again.');
        }
        return source;
    }

    async function run(action: 'process' | 'push' | 'import') {
        if (action === 'import') {
            const local = await (await import('../local.ts')).openLocalImport();
            try { await processItems(local.client); }
            finally { await local.dispose(); }
        } else {
            await processItems(action === 'push' ? (await import('../client.ts')).createClipClient() : undefined);
        }
    }

    async function processItems(client?: ClipClient) {
        let failed = 0;
        for (const item of items) {
            if (complete(item)) continue;
            active = item.id;
            let updated: Item;
            try {
                const source = await check(item,false);
                const selection = { ...source.metadata, startFrame:item.selection.startFrame, visibility:item.selection.visibility };
                const result = await processSelection(source.path,selection,work,client);
                const status = result.status === 'verified' ? 'verified' : client?.local ? 'imported' : result.status === 'draft' ? 'draft' : 'skipped';
                updated = { ...item, status, clipId:result.id };
            } catch (error) {
                console.error(item.relativePath, String(error));
                failed++;
                updated = { ...item, status:'failed' };
            }
            await save(items.map(entry => entry.id === item.id ? updated : entry));
        }
        message = failed ? `${failed} failed. Check the terminal, then review to retry.`
            : client?.local ? 'Local import finished. See Clips in local admin. Existing clips were skipped.'
            : client ? 'Upload finished. No clips published.' : 'Local files verified in .clip-work.';
    }

    async function change(body: Record<string,unknown>) {
        if (busy || body.revision !== revision) throw new SelectorError('Queue changed. Refresh and try again.');
        busy = true;
        message = '';
        let running = false;
        try {
            const item = items.find(entry => entry.id === body.id);
            if (body.action === 'save') {
                const { file, startFrame, visibility } = body;
                if (typeof file !== 'string' || typeof startFrame !== 'number'
                    || (visibility !== 'public' && visibility !== 'private')
                    || (body.id !== undefined && (!item || complete(item)))) {
                    throw new SelectorError('Choose a source, start frame and visibility.');
                }
                const source = await sources.inspect(file);
                if (source.stamp !== body.stamp || !validStart(startFrame,source.metadata.durationMs)) {
                    throw new SelectorError('Source changed or interval outside the recording. Reload the selection.');
                }
                if (items.some(other => other !== item && other.selection.checksum === source.metadata.checksum
                    && other.selection.startFrame === startFrame)) throw new SelectorError('This interval is already queued.');
                const entry: Item = {
                    id:item?.id ?? randomUUID(), file, relativePath:source.name, durationMs:7000,
                    selection:{ ...source.metadata,startFrame,visibility }, status:'pending',
                };
                await save(item ? items.map(other => other === item ? entry : other) : [...items,entry]);
            } else if (body.action === 'remove' && item) {
                await save(items.filter(other => other !== item));
            } else if (body.action === 'review') {
                review = undefined;
                const seen = new Set<string>();
                for (const entry of items.filter(entry => !complete(entry))) {
                    await check(entry,!seen.has(entry.file));
                    seen.add(entry.file);
                }
                if (!seen.size) throw new SelectorError('Add a selection to review.');
                review = randomUUID();
            } else if (body.action === 'process' || body.action === 'push' || body.action === 'import') {
                if (!review || body.review !== review || (body.action === 'push' && !allowPush)
                    || (body.action === 'import' && !allowLocal)) {
                    throw new SelectorError('Review the current queue and confirm an enabled action.');
                }
                review = undefined;
                running = true;
                void run(body.action).catch(error => {
                    console.error(String(error));
                    message = 'Processing stopped. Check the terminal and retry.';
                }).finally(() => { active = ''; busy = false; });
            } else throw new SelectorError('Unknown queue action.');
        } finally {
            if (!running) busy = false;
        }
        return { ...state(), review:body.action === 'review' ? review : undefined };
    }

    return { state,change };
}
