import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { mkdtemp, readFile, rm, truncate, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { localPlatform, migrate } from './platform.ts';
import { clipIngest } from '../src/lib/clips/ingest.ts';
import { clipAssetKey } from '../src/lib/clips/assets.ts';
import { captureTime, encoding, mime, validStart, variants, type Manifest, type Selection } from '../src/lib/clips/selection.ts';
import { processSelection } from '../scripts/clips/process.ts';
import { inspect, preflight, run as command, sha256, sourceInfo, withinFrame } from '../scripts/clips/probe.ts';
import type { ClipClient } from '../scripts/clips/client.ts';

const selection: Selection = {
    filename:'canon.mp4', checksum:'c'.repeat(64), startFrame:51, durationMs:10000, visibility:'private',
    hasAudio:true, make:'Canon', model:'Canon LEGRIA HF R506', recordedAt:'2026:12:31 23:59:59',timezone:'+01:00',
};
const token = 'local-clip-token';

function call(env: Cloudflare.Env, body: unknown, secret = token) {
    return clipIngest(new Request('https://local.test/api/admin/clips/ingest',{
        method:'POST', headers:{Authorization:'Bearer ' + secret,'Content-Type':'application/json'},
        body:JSON.stringify(body),
    }),{...env,ADMIN_HOSTNAME:undefined,CLIP_INGEST_TOKEN:token});
}

test('frame bounds and camera local calendar are independent of host timezone', () => {
    assert.equal(captureTime(selection),'2027-01-01T00:00:00.020');
    assert.equal(captureTime({...selection,recordedAt:'2026:02:30 00:00:00'}),null);
    assert.equal(captureTime({...selection,recordedAt:null}),null);
    assert.ok(withinFrame(7.020,7000));
    assert.ok(withinFrame(6.980,7000));
    assert.ok(!withinFrame(7.021,7000));
    assert.ok(!withinFrame(6.979,7000));
    assert.ok(validStart(0,7000));
    assert.ok(validStart(150,10000));
    for (const frame of [-1,1.5,151]) assert.ok(!validStart(frame,10000));
    assert.ok(!validStart(0,6980));
});

test('restricted concurrent reservations and verified finalize preserve edited records', async t => {
    const platform = await localPlatform();
    t.after(()=>platform.dispose());
    const env = platform.env;
    const db = env.DB;
    await migrate(db);
    await db.prepare("INSERT INTO cameras(id,manufacturer,model) VALUES ('cam','CANON','Legria  HF R506')").run();
    const reserve = {action:'reserve',selection};
    const request = new Request('https://local.test/',{method:'POST'});
    assert.equal((await clipIngest(request,{...env,CLIP_INGEST_TOKEN:undefined,ADMIN_HOSTNAME:undefined})).status,503);
    assert.equal((await clipIngest(request,{...env,ADMIN_HOSTNAME:'film-archive-admin.yifeifang.workers.dev'})).status,404);
    assert.equal((await call(env,reserve,'wrong')).status,401);
    assert.equal((await call(env,{action:'reserve',selection:{...selection,filename:'../source.mp4'}})).status,400);
    assert.equal((await call(env,{action:'reserve',selection:{...selection,startFrame:151}})).status,400);
    const responses = await Promise.all([call(env,reserve),call(env,reserve)]);
    const [a,b] = await Promise.all(responses.map(r=>r.json()));
    assert.equal(a.status,'processing',JSON.stringify(a));
    assert.equal(a.id,b.id);
    assert.equal(a.firstFrame,true);
    assert.equal((await call(env,{...reserve,selection:{...selection,visibility:'public'}})).status,409);
    const other = await call(env,{...reserve,selection:{...selection,startFrame:52,visibility:'public',model:'Unknown'}});
    assert.notEqual((await other.json()).id,a.id);
    assert.equal(await db.prepare('SELECT count(*) n FROM clips').first('n'),2);
    assert.equal(await db.prepare('SELECT camera_id FROM clips WHERE selection_start_frame=52').first('camera_id'),null);
    const read = () => db.prepare('SELECT * FROM clips WHERE id=?').bind(a.id).first();
    assert.equal((await read())?.camera_id,'cam');
    const assets = {} as Manifest;
    const finish = () => call(env,{action:'finalize',selection,id:a.id,assets});
    for (const variant of variants) {
        const bytes = Buffer.from(variant);
        const checksum = createHash('sha256').update(bytes).digest('hex');
        assets[variant] = { bytes:bytes.length,checksum };
        if (variant === 'first') assert.equal((await finish()).status,422);
        await env.PRIVATE_CLIPS.put(clipAssetKey(a.id,encoding,variant),bytes,
            {sha256:checksum,httpMetadata:{contentType:mime[variant]}});
    }
    const incorrect = structuredClone(assets);
    incorrect.full.checksum = '0'.repeat(64);
    assert.equal((await call(env,{action:'finalize',selection,id:a.id,assets:incorrect})).status,422);
    assert.equal((await read())?.status,'processing');
    const result = await finish();
    assert.equal(result.status,201,await result.text());
    assert.equal((await read())?.first_checksum,assets.first.checksum);
    assert.equal((await read())?.capture_date_confirmed,0);
    assert.equal((await read())?.status,'draft');
    await db.prepare(`UPDATE clips SET description='curated', status='published', published_at=CURRENT_TIMESTAMP,
        capture_date_confirmed=1 WHERE id=?`).bind(a.id).run();
    const before = await read();
    assert.equal((await (await finish()).json()).status,'existing');
    assert.equal((await (await call(env,{...reserve,selection:{...selection,visibility:'public'}})).json()).id,a.id);
    assert.deepEqual(await read(),before);
});

test('real Canon selections resume after a partial upload without changing the original',
    {skip:!process.env.CLIP_TEST_SOURCE}, async t => {
    const source = resolve(process.env.CLIP_TEST_SOURCE!);
    await preflight();
    const metadata = await sourceInfo(source);
    const platform = await localPlatform();
    t.after(()=>platform.dispose());
    const env = platform.env;
    await migrate(env.DB);
    let interrupt = true;
    const client: ClipClient = {
        async request(s,final) {
            const response = await call(env,{action:final ? 'finalize':'reserve',selection:s,...final});
            const result = await response.json();
            assert.ok(response.ok,JSON.stringify(result));
            return result;
        },
        async put(r,v,path,asset) {
            if (interrupt && v === 'preview') {
                interrupt = false;
                throw new Error('simulated interruption');
            }
            const bucket = r.visibility === 'private' ? env.PRIVATE_CLIPS : env.PUBLIC_CLIPS;
            await bucket.put(clipAssetKey(r.id,encoding,v),await readFile(path),{
                sha256:asset.checksum,httpMetadata:{contentType:mime[v]},onlyIf:{etagDoesNotMatch:'*'},
            });
        },
    };
    const work = await mkdtemp(resolve(tmpdir(),'canon-test-'));
    t.after(() => rm(work,{ recursive:true,force:true }));
    const run = (s: Selection) => processSelection(source,s,work,client);
    const first: Selection = {...metadata,startFrame:51,visibility:'private'};
    const last: Selection = {...metadata,startFrame:metadata.durationMs/20-350,visibility:'public'};
    await assert.rejects(run(first),/simulated interruption/);
    assert.equal(await env.DB.prepare('SELECT status FROM clips').first('status'),'processing');
    for (const s of [first,last]) {
        assert.equal((await run(s)).status,'draft');
        assert.equal((await run(s)).status,'skipped');
    }
    assert.equal((await env.PRIVATE_CLIPS.list()).objects.length,variants.length);
    assert.equal((await env.PUBLIC_CLIPS.list()).objects.length,variants.length);
    assert.equal(await sha256(source),metadata.checksum);
});

test('silent CFR footage stays silent, short and truncated inputs fail before upload',
    { skip: !process.env.CLIP_TEST_SOURCE }, async t => {
    const work = await mkdtemp(resolve(tmpdir(),'silent-test-'));
    t.after(() => rm(work,{ recursive:true,force:true }));
    const silent = resolve(work,'silent.mp4');
    await command('ffmpeg',['-v','error','-i',resolve(process.env.CLIP_TEST_SOURCE!),'-map','0:v:0',
        '-an','-c:v','libx264','-preset','ultrafast','-t','8','-movflags','+faststart',silent]);
    const s = await sourceInfo(silent);
    assert.equal(s.hasAudio,false);
    const result = await processSelection(silent,{...s,startFrame:0,visibility:'private'},work);
    assert.ok(result.dir);
    assert.equal((await inspect(resolve(result.dir,'full.mp4'),'full')).hasAudio,false);
    const short = resolve(work,'short.mp4');
    await command('ffmpeg',['-v','error','-i',silent,'-c','copy','-t','6',short]);
    await assert.rejects(sourceInfo(short));
    await truncate(silent,65536);
    await assert.rejects(sourceInfo(silent));
});

test('local import persists isolated drafts, verifies retries and skips duplicates', async t => {
    const { getPlatformProxy } = await import('wrangler');
    const { openLocalImport } = await import('../scripts/clips/local.ts');
    const dir = await mkdtemp(resolve(tmpdir(),'clip-local-'));
    t.after(() => rm(dir,{recursive:true,force:true}));
    const persist = {path:resolve(dir,'state')};
    const connect = () => getPlatformProxy<Cloudflare.Env>({persist,remoteBindings:false});
    const setup = await connect();
    try { await migrate(setup.env.DB); } finally { await setup.dispose(); }
    const local = await openLocalImport(persist);
    const { client } = local;
    try {
        for (const item of [selection,{...selection,visibility:'public' as const,startFrame:52}]) {
            const reservation = await client.request(item);
            const assets = {} as Manifest;
            const final = {id:reservation.id,assets};
            for (const variant of variants) {
                const path = resolve(dir,variant);
                const bytes = Buffer.from(variant);
                await writeFile(path,bytes);
                assets[variant] = {bytes:bytes.length,checksum:createHash('sha256').update(bytes).digest('hex')};
                if (variant === 'first') await assert.rejects(client.request(item,final));
                await client.put(reservation,variant,path,assets[variant]);
                await client.put(reservation,variant,path,assets[variant]);
            }
            assert.equal((await client.request(item,final)).status,'draft');
            assert.equal((await client.request(item)).status,'existing');
        }
    } finally { await local.dispose(); }
    const check = await connect();
    try {
        const { DB, PRIVATE_CLIPS, PUBLIC_CLIPS } = check.env;
        assert.equal(await DB.prepare("SELECT count(*) n FROM clips WHERE status='draft'").first('n'),2);
        for (const [visibility,bucket] of [['private',PRIVATE_CLIPS],['public',PUBLIC_CLIPS]] as const) {
            const id = await DB.prepare('SELECT id FROM clips WHERE visibility=?').bind(visibility).first<string>('id');
            assert.equal((await bucket.list()).objects.length,variants.length);
            for (const variant of variants) assert.ok(await bucket.head(clipAssetKey(id!,encoding,variant)));
        }
    } finally { await check.dispose(); }
});
