import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, join, relative } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { sourceInfo } from '../probe.ts';

export class SelectorError extends Error {}

export const hash = (text: string) => createHash('sha256').update(text).digest('hex');

export async function discover(input: string) {
    const root = await realpath(input);
    const directory = (await lstat(root)).isDirectory();
    const files = new Map<string, { path: string; name: string }>();
    async function visit(path: string) {
        const info = await lstat(path);
        if (info.isDirectory()) {
            for (const item of await readdir(path, { withFileTypes: true })) {
                if (!item.name.startsWith('.') && (item.isDirectory() || item.isFile())) {
                    await visit(join(path, item.name));
                }
            }
        } else if (info.isFile() && /\.mp4$/i.test(path)) {
            const name = directory ? relative(root, path) : basename(root);
            files.set(hash(name), { path, name });
        }
    }
    await visit(root);
    if (!files.size) throw new SelectorError('No MP4 recordings found in the selected location.');

    async function lookup(id: string) {
        const file = files.get(id);
        if (!file || await realpath(file.path).catch(() => null) !== file.path) {
            throw new SelectorError('Recording missing or moved. Restart the selector to refresh files.');
        }
        const info = await lstat(file.path, { bigint: true });
        if (!info.isFile()) throw new SelectorError('Expected a regular recording.');
        return { ...file, stamp: [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join('-') };
    }

    const cache = new Map<string, { stamp: string; task: ReturnType<typeof sourceInfo> }>();
    async function inspect(id: string, refresh = false) {
        const file = await lookup(id);
        let cached = cache.get(id);
        if (refresh || cached?.stamp !== file.stamp) {
            cached = { stamp: file.stamp, task: sourceInfo(file.path) };
            cache.set(id, cached);
        }
        const metadata = await cached.task.catch(error => {
            cache.delete(id);
            console.error(String(error));
            throw new SelectorError('Cannot read this recording. Check the 50 fps Canon profile, duration and terminal output.');
        });
        if ((await lookup(id)).stamp !== file.stamp) throw new SelectorError('Recording changed. Select it again.');
        return { ...file, metadata };
    }

    return {
        root, inspect, lookup,
        list: [...files].map(([id, file]) => ({ id, name: file.name }))
            .sort((a,b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    };
}

export async function serveRecording(path: string, req: IncomingMessage, res: ServerResponse) {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
        const { size } = await file.stat();
        const range = req.headers.range;
        let start = 0, end = size - 1;
        res.setHeader('Accept-Ranges','bytes');
        res.setHeader('Content-Type','video/mp4');
        if (range !== undefined) {
            const match = /^bytes=(\d*)-(\d*)$/.exec(range);
            if (match) {
                start = match[1] ? Number(match[1]) : Math.max(size - Number(match[2]), 0);
                if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
            }
            if (!match || !Number.isSafeInteger(start) || start > end) {
                res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end();
                return;
            }
            res.statusCode = 206;
            res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
        }
        res.setHeader('Content-Length', end - start + 1);
        if (req.method === 'HEAD' || !size) return void res.end();
        await pipeline(file.createReadStream({ start, end }), res);
    } finally {
        await file.close();
    }
}
