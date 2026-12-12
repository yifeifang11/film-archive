import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import { once } from 'node:events';
import { discover, SelectorError, serveRecording } from './sources.ts';
import { createQueue } from './queue.ts';

async function readAction(request: IncomingMessage) {
    let text = '';
    request.setEncoding('utf8');
    for await (const chunk of request) {
        text += chunk;
        if (text.length > 4096) throw new SelectorError('Request too large.');
    }
    try {
        const body = JSON.parse(text);
        if (body && typeof body === 'object' && !Array.isArray(body)) return body;
    } catch {}
    throw new SelectorError('Invalid action.');
}

export async function startSelector(input: string, work: string, allowPush = false, allowLocal = false) {
    if (allowPush && allowLocal) throw new Error('Choose one draft destination.');
    const sources = await discover(input);
    const queue = await createQueue(sources,work,allowPush,allowLocal);
    const token = randomBytes(32).toString('hex');
    const assets = new Map([
        ['/', ['index.html','text/html']],
        ['/selector.css', ['selector.css','text/css']],
        ['/selector.js', ['selector.js','text/javascript']],
    ]);
    let host = '';
    const server = createServer(async (request,response) => {
        const path = request.url ?? '';
        response.setHeader('Cache-Control','private, no-store');
        response.setHeader('X-Content-Type-Options','nosniff');
        response.setHeader('Cross-Origin-Resource-Policy','same-origin');
        response.setHeader('Referrer-Policy','no-referrer');
        response.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'");
        const send = (body: unknown, status = 200) => {
            response.writeHead(status, { 'Content-Type':'application/json' }).end(JSON.stringify(body));
        };
        try {
            const origin = request.headers.origin;
            const site = request.headers['sec-fetch-site'];
            if (request.headers.host !== host || (origin && origin !== 'http://' + host)
                || (site && site !== 'same-origin' && site !== 'none')) return send({error:'Forbidden'},403);
            if (request.method === 'POST' && path === '/queue') {
                if (origin !== 'http://' + host || request.headers['x-selector-token'] !== token
                    || request.headers['content-type'] !== 'application/json') return send({error:'Forbidden'},403);
                return send(await queue.change(await readAction(request)));
            }
            if (request.method !== 'GET' && request.method !== 'HEAD') return send({error:'Method not allowed'},405);
            const asset = assets.get(path);
            if (asset) {
                const bytes = await readFile(new URL(asset[0], import.meta.url));
                response.writeHead(200, { 'Content-Type':asset[1] + '; charset=utf-8' }).end(bytes);
                return;
            }
            if (path === '/state') return send({ token,files:sources.list,...queue.state() });
            const match = /^\/(media|info)\/([a-f0-9]{64})$/.exec(path);
            if (!match) return send({error:'Not found'},404);
            if (match[1] === 'media') {
                await serveRecording((await sources.lookup(match[2])).path,request,response);
                return;
            }
            const { metadata,stamp } = await sources.inspect(match[2]);
            return send({ stamp, durationMs:metadata.durationMs, camera:metadata.model ?? metadata.make,
                recordedAt:metadata.recordedAt, timezone:metadata.timezone });
        } catch (error) {
            if (response.destroyed || response.headersSent) return response.destroy();
            if (error instanceof SelectorError) return send({error:error.message},400);
            console.error(String(error));
            send({error:'Local operation failed. Check the terminal.'},500);
        }
    });
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Could not open local selector.');
    host = '127.0.0.1:' + address.port;
    return { server,url:'http://' + host };
}
