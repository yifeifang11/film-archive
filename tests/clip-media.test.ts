import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { apply, localPlatform, migrate } from './platform.ts';
import { clipAssetKey, mediaPath } from '../src/lib/clips/assets.ts';
import { mime, variants } from '../src/lib/clips/selection.ts';
import { adminPreview, visitorMedia } from '../src/lib/clips/media.ts';
import { publishClip, getStoredClip } from '../src/lib/clips/publication.ts';
import { changeClip } from '../src/lib/clips/storage-operations.ts';

const origin = 'https://archive.test';
const id = 'sample';
const key = (variant: typeof variants[number]) => clipAssetKey(id,'v1',variant);
const data = '0123456789';
const checksum = createHash('sha256').update(data).digest('hex');
const ok = async () => Response.json({success:true});
const admin = { ALLOW_PRIVATE_PUBLICATION:'true',CLIP_CACHE_ORIGIN:origin,
    CLIP_PURGE_ZONE_ID:'a'.repeat(32),CLIP_PURGE_TOKEN:'test-only' };
const url = (asset: string) => origin + mediaPath(id,asset,'public');
const get = (asset = key('full'), headers: Record<string,string> = {}, method = 'GET') =>
    new Request(url(asset),{ method,headers });

async function setup(t: test.TestContext) {
    const platform = await localPlatform();
    t.after(() => platform.dispose());
    const env = { ...platform.env,...admin, ADMIN_HOSTNAME:undefined };
    await migrate(env.DB);
    await env.DB.prepare(`INSERT INTO clips (
        id,status,visibility,source_checksum,source_filename,source_duration_ms,selection_start_frame,
        timestamp_provenance,source_width,source_height,source_fps_num,source_fps_den,
        width,height,fps_num,fps_den,has_audio,encoding_version,verified_at,poster_timestamp_ms,
        full_key,preview_key,poster_key,first_key,full_bytes,preview_bytes,poster_bytes,first_bytes,
        full_checksum,preview_checksum,poster_checksum,first_checksum,captured_date,capture_date_confirmed)
        VALUES (?, 'draft','public',?,'source.mp4',8000,0,'test',1920,1080,50,1,
            1920,1080,50,1,1,'v1',CURRENT_TIMESTAMP,3500,?,?,?,?,10,10,10,10,?,?,?,?,'2026-01-01',1)`)
        .bind(id,checksum,...variants.map(key),checksum,checksum,checksum,checksum).run();
    for (const variant of variants) {
        await env.PUBLIC_CLIPS.put(key(variant),data,{sha256:checksum,httpMetadata:{contentType:mime[variant]}});
    }
    return env;
}

test('draft isolation, exact-key media, single byte ranges, conditional requests and HEAD', async t => {
    const env = await setup(t);
    for (const variant of variants) {
        const asset = key(variant);
        for (const friend of [false,true]) {
            for (const method of ['GET','HEAD']) {
                const request = get(asset,{Range:'bytes=2-'},method);
                const denied = await visitorMedia(env,request,id,asset,'public',friend);
                assert.equal(denied.status,404);
                assert.equal(denied.headers.get('cache-control'),'private, no-store');
                const preview = await adminPreview(env,request,id,variant);
                assert.equal(preview.status,206);
                assert.equal(preview.headers.get('cache-control'),'private, no-store');
                assert.equal(await preview.text(),method === 'HEAD' ? '' : '23456789');
            }
        }
    }
    assert.equal((await adminPreview(env,get(),id,'../full')).status,404);
    await publishClip(env,id);
    const etag = '"' + checksum + '"';
    for (const variant of variants) {
        const asset = key(variant);
        const serve = (headers = {},method = 'GET') => visitorMedia(env,get(asset,headers,method),id,asset,'public',false);
        for (const method of ['GET','HEAD']) {
            const response = await serve({},method);
            assert.equal(response.status,200);
            assert.equal(response.headers.get('accept-ranges'),'bytes');
            assert.equal(response.headers.get('content-type'),mime[variant]);
            assert.equal(response.headers.get('content-length'),'10');
            assert.equal(await response.text(),method === 'GET' ? data : '');
            for (const [spec,expected,bounds] of [['2-4','234','2-4'],['8-','89','8-9'],['-4','6789','6-9'],
                ['-20',data,'0-9'],['8-50','89','8-9'],['0-0','0','0-0']]) {
                const partial = await serve({Range:'bytes=' + spec},method);
                assert.equal(partial.status,206);
                assert.equal(partial.headers.get('content-range'),'bytes ' + bounds + '/10');
                assert.equal(partial.headers.get('content-length'),String(expected.length));
                assert.equal(await partial.text(),method === 'GET' ? expected : '');
            }
            for (const spec of ['1-2,5-6','10-','3-2','-0','-','junk','999999999999999999999-']) {
                const invalid = await serve({Range:'bytes=' + spec},method);
                assert.equal(invalid.status,416);
                assert.equal(invalid.headers.get('content-range'),'bytes */10');
                assert.equal(invalid.body,null);
            }
            assert.equal((await serve({'If-None-Match':'W/'+etag},method)).status,304);
            assert.equal((await serve({'If-Match':'"stale"'},method)).status,412);
            assert.equal((await serve({'If-Range':'"stale"',Range:'bytes=0-1'},method)).status,200);
            assert.equal((await serve({'If-Range':etag,Range:'bytes=0-1'},method)).status,206);
        }
    }
    assert.equal((await visitorMedia({...env,ADMIN_HOSTNAME:'admin.test'},get(),id,key('full'),'public',true)).status,404);
    assert.equal((await visitorMedia(env,get(),id,clipAssetKey(id,'old','full'),'public',true)).status,404);
    const noDb = { ...env, DB:{prepare(){throw Error('unexpected D1 read');}} as unknown as D1Database };
    assert.equal((await visitorMedia(noDb,get(),id,'clips/sample/../full.mp4','public',true)).status,404);
    assert.equal((await visitorMedia(noDb,get(),id,key('full'),'private',false)).status,404);
});

test('verification, warm cache revocation, failed purge recovery and archive', async t => {
    const env = await setup(t);
    await env.DB.prepare('UPDATE clips SET capture_date_confirmed=0').run();
    await assert.rejects(publishClip(env,id),/confirm/);
    await env.DB.prepare('UPDATE clips SET capture_date_confirmed=1').run();
    await env.PUBLIC_CLIPS.put(key('full'),'abcdefghij',{httpMetadata:{contentType:mime.full},
        sha256:createHash('sha256').update('abcdefghij').digest('hex')});
    await assert.rejects(publishClip(env,id),/invalid full/);
    await env.PUBLIC_CLIPS.put(key('full'),data,{sha256:checksum,httpMetadata:{contentType:mime.full}});
    await publishClip(env,id);
    let reads = 0, writes = 0;
    let stored: Response | undefined;
    const tasks: Promise<unknown>[] = [];
    const edge = {
        open:async () => ({
            match:async () => { reads++; return stored?.clone(); },
            put:async (_:Request, response:Response) => { writes++; stored = response; },
        } as unknown as Cache),
        waitUntil:(task:Promise<unknown>) => { tasks.push(task); },
    };
    const serve = (headers = {}) => visitorMedia(env,get(key('full'),headers),id,key('full'),'public',false,edge);
    assert.equal(await (await serve({Range:'bytes=0-2'})).text(),'012');
    assert.equal(writes,0);
    assert.equal(await (await serve()).text(),data);
    await Promise.all(tasks);
    assert.equal(await (await serve()).text(),data);
    assert.equal(writes,1);
    assert.equal(reads,2);
    await assert.rejects(changeClip(env,id,'unpublish',async () => Response.json({success:false})),/purge failed/);
    assert.equal((await serve()).status,404);
    assert.equal((await serve({'If-None-Match':'*'})).status,404);
    assert.equal(reads,2);
    await assert.rejects(publishClip(env,id),/pending/);
    const retry = await changeClip(env,id,'unpublish',async (_,options) => {
        const {files} = JSON.parse(String(options?.body));
        for (const v of variants) assert.ok(files.includes(url(key(v))));
        return ok();
    });
    assert.equal(retry.status,'draft');
    assert.equal((await env.PUBLIC_CLIPS.list()).objects.length,variants.length);
    await publishClip(env,id);
    await changeClip(env,id,'archive',ok);
    assert.equal((await serve()).status,404);
    assert.equal((await adminPreview(env,get(),id,'full')).status,200);
    await assert.rejects(publishClip(env,id),/draft/);
});

test('moves fence concurrent writes, recover partial copies and purge failures, and protect private playback', async t => {
    const env = await setup(t);
    const db = env.DB;
    await publishClip(env,id);
    await assert.rejects(changeClip({...env,ALLOW_PRIVATE_PUBLICATION:'false'},id,'private',ok),/disabled/);
    await env.PUBLIC_CLIPS.delete(key('preview'));
    await assert.rejects(changeClip(env,id,'private',ok),/source preview/);
    assert.equal((await env.PRIVATE_CLIPS.list()).objects.length,1);
    assert.ok(await env.PUBLIC_CLIPS.head(key('full')));
    assert.equal((await visitorMedia(env,get(),id,key('full'),'public',true)).status,404);
    await assert.rejects(changeClip(env,id,'delete',ok),/pending/);
    await db.prepare("UPDATE clip_storage_operations SET lease='busy',leased_until=unixepoch()+900").run();
    await assert.rejects(changeClip(env,id,'private',ok),/pending/);
    await db.prepare('UPDATE clip_storage_operations SET leased_until=0').run();
    await env.PUBLIC_CLIPS.put(key('preview'),data,{sha256:checksum,httpMetadata:{contentType:mime.preview}});
    await assert.rejects(changeClip(env,id,'private',async () => Response.json({success:false})),/purge failed/);
    assert.equal((await env.PUBLIC_CLIPS.list()).objects.length,0);
    assert.equal((await env.PRIVATE_CLIPS.list()).objects.length,variants.length);
    const pending = await getStoredClip(db,id);
    assert.equal(pending?.status,'archived');
    assert.equal((await adminPreview(env,get(),id,'full')).status,404);
    await changeClip(env,id,'private',ok);
    const moved = await getStoredClip(db,id);
    assert.equal(moved?.status,'published');
    for (const v of variants) {
        const asset = moved![`${v}_key`];
        for (const method of ['HEAD','GET']) {
            const request = get(asset,{Range:'bytes=-2'},method);
            const served = await visitorMedia(env,request,id,asset,'private',true);
            assert.equal(served.status,206);
            assert.equal(served.headers.get('Cache-Control'),'private, no-store');
            assert.equal(await served.text(),method === 'HEAD' ? '' : '89');
            assert.equal((await visitorMedia(env,request,id,asset,'private',false)).status,404);
            assert.equal((await visitorMedia(env,request,id,asset,'public',true)).status,404);
        }
    }
    await changeClip(env,id,'unpublish',ok);
    await assert.rejects(publishClip({...env,ALLOW_PRIVATE_PUBLICATION:'false'},id),/disabled/);
    await publishClip(env,id);
    await changeClip(env,id,'public',ok);
    const restored = await getStoredClip(db,id);
    assert.notEqual(restored?.full_key,key('full'));
    assert.equal((await env.PRIVATE_CLIPS.list()).objects.length,0);
    assert.equal((await visitorMedia(env,get(),id,key('full'),'public',false)).status,404);
    assert.equal((await visitorMedia(env,get(),id,restored!.full_key,'public',false)).status,200);
    await assert.rejects(changeClip(env,id,'delete',async () => Response.json({success:false})),/purge failed/);
    assert.equal((await getStoredClip(db,id))?.status,'archived');
    await changeClip(env,id,'delete',ok);
    assert.equal(await getStoredClip(db,id),null);
    assert.equal((await env.PUBLIC_CLIPS.list()).objects.length,0);
    assert.equal((await changeClip(env,id,'delete',ok)).outcome,'skipped');
});

test('each poster, preview, range and replay request has one indexed authorization read', async t => {
    const env = await setup(t);
    await publishClip(env,id);
    await apply(env.DB,'tests/fixtures/v1.sql');
    const baseline = await env.DB.prepare(`SELECT id FROM photos WHERE id=? AND status='published'
        AND visibility='public' AND ? IN (small_key,medium_key,large_key)`).bind('p','s').all();
    const reads: number[] = [];
    const db = {
        prepare(sql: string) {
            return { bind(...args: unknown[]) {
                return { async first() {
                    const result = await env.DB.prepare(sql).bind(...args).all();
                    reads.push(result.meta.rows_read);
                    return result.results[0];
                }};
            }};
        },
    } as unknown as D1Database;
    const store = {...env,DB:db};
    for (const v of ['poster','preview','full','full'] as const) {
        const headers: Record<string,string> = v === 'full' ? {Range:'bytes=0-4'} : {};
        const response = await visitorMedia(store,get(key(v),headers),id,key(v),'public',false);
        assert.equal(await response.text(),v === 'full' ? '01234' : data);
    }
    t.diagnostic('D1 rows read per V1 image: ' + baseline.meta.rows_read + '. Clip requests: ' + reads.join(', '));
    assert.deepEqual(reads,Array(4).fill(baseline.meta.rows_read));
});

test('cleanup failure keeps a verified destination and retryable lease without exposing either bucket', async t => {
    const env = await setup(t);
    await publishClip(env,id);
    const broken = {
        get: env.PUBLIC_CLIPS.get.bind(env.PUBLIC_CLIPS),
        delete: async () => { throw new Error('Simulated interrupted R2 delete'); },
    } as unknown as R2Bucket;
    await assert.rejects(changeClip({...env,PUBLIC_CLIPS:broken},id,'private',ok),/interrupted/);
    const pending = await getStoredClip(env.DB,id);
    assert.equal(pending?.pending,'private');
    assert.equal(pending?.status,'archived');
    assert.equal((await env.PUBLIC_CLIPS.list()).objects.length,variants.length);
    assert.equal((await env.PRIVATE_CLIPS.list()).objects.length,variants.length);
    assert.equal((await visitorMedia(env,get(),id,key('full'),'public',false)).status,404);
    assert.equal((await visitorMedia(env,get(),id,pending!.full_key,'private',true)).status,404);
    await changeClip(env,id,'private',ok);
    assert.equal((await getStoredClip(env.DB,id))?.status,'published');
    assert.equal((await env.PUBLIC_CLIPS.list()).objects.length,0);
});

test('clip edits share normalized people and enforce metadata guards and bounded inbox filters', async t => {
    const { editClip, listAdminClips } = await import('../src/lib/clips/admin.ts');
    const env = await setup(t);
    const db = env.DB;
    await apply(db,'tests/fixtures/v1.sql');
    const list = (query = '') => listAdminClips(db,new URLSearchParams(query));
    const original = (await list()).clips[0];
    assert.equal(original.poster_version,'sample.v1');
    assert.equal((await list('visibility=private')).clips.length,0);
    await assert.rejects(list('status=bogus'),/filters/);
    await assert.rejects(list('page=0'),/filters/);
    await assert.rejects(editClip(db,id,{status:'published'}),/metadata/);
    await assert.rejects(editClip(db,id,{camera_id:'missing'}),/camera/);
    await assert.rejects(editClip(db,id,{captured_time:'24:00'}),/time/);
    await assert.rejects(editClip(db,id,{captured_date:'2026-02-30'}),/date/);
    await assert.rejects(editClip(db,id,{people:['single']}),/first and last/);
    await editClip(db,id,{description:'Evening',camera_id:'video',captured_date:'2026-02-01',captured_time:'21:45',
        updated_at:original.updated_at,people:[' TEST   Person ','Ｔest Person','Another Name']});
    const edited = (await list()).clips[0];
    assert.equal(edited.capture_date_confirmed,0);
    assert.equal(edited.captured_time,'21:45:00');
    assert.equal(edited.camera_id,'video');
    assert.deepEqual(edited.people,['Another Name','Test Person']);
    assert.equal(await db.prepare('SELECT count(*) n FROM people').first('n'),2);
    await assert.rejects(editClip(db,id,{updated_at:original.updated_at,people:[]}),/changed/);
    await assert.rejects(publishClip(env,id),/confirm/);
    await editClip(db,id,{capture_date_confirmed:true,people:[],captured_time:null});
    await publishClip(env,id);
    await assert.rejects(editClip(db,id,{captured_date:null,people:['Wrong Name']}),/confirmed/);
    assert.equal((await list('status=published')).clips[0].people.length,0);
    assert.equal(await db.prepare('SELECT count(*) n FROM photo_people').first('n'),1);
    await assert.rejects(changeClip(env,id,'archive',async () => Response.json({success:false})),/purge/);
    assert.equal((await list('status=published')).clips[0].pending,'archive');
    await assert.rejects(editClip(db,id,{people:['Wrong Name']}),/unavailable/);
    assert.equal(await db.prepare('SELECT count(*) n FROM people').first('n'),2);
    await db.batch(Array.from({length:25},(_,i) => db.prepare(`INSERT INTO clips (
        id,visibility,source_checksum,source_filename,source_duration_ms,selection_start_frame,
        timestamp_provenance,source_width,source_height,source_fps_num,source_fps_den)
        VALUES (?,'private',?,'second.mp4',8000,?,'test',1920,1080,50,1)`).bind('c'+i,'a'.repeat(64),i)));
    const first = await list('status=processing&visibility=private');
    const last = await list('status=processing&visibility=private&page=2');
    assert.equal(first.clips.length,24);
    assert.ok(first.hasNext && !last.hasNext);
    assert.equal(new Set([...first.clips,...last.clips].map(c => c.id)).size,25);
});

test('poster validation, concurrent saves, failed writes and retryable cleanup preserve videos', async t => {
    const { default: sharp } = await import('sharp');
    const { replacePoster, retryPoster } = await import('../src/lib/clips/poster.ts');
    const { posterVersion } = await import('../src/lib/clips/admin.ts');
    const env = await setup(t);
    const image = async (width = 640) => new Uint8Array(await sharp({
        create:{width,height:360,channels:3,background:'#217678'},
    }).webp({quality:85}).toBuffer());
    const body = await image();
    const req = (version='sample.v1',time='1000',bytes=body,type='image/webp') => new Request(origin+'/poster',{
        method:'POST',headers:{'Content-Type':type,'If-Match':'"'+version+'"','X-Poster-Time-Ms':time},body:bytes,
    });
    const clip = () => getStoredClip(env.DB,id);
    await assert.rejects(replacePoster(env,id,req('other.v1'),ok),/changed/);
    for (const time of ['-1','1','7000','1.2','']) await assert.rejects(replacePoster(env,id,req(undefined,time),ok),/frame/);
    await assert.rejects(replacePoster(env,id,req(undefined,undefined,await image(620)),ok),/640/);
    await assert.rejects(replacePoster(env,id,req(undefined,undefined,body.slice(0,32)),ok),/640/);
    await assert.rejects(replacePoster(env,id,req(undefined,undefined,new Uint8Array(524289)),ok),/512/);
    await assert.rejects(replacePoster(env,id,req(undefined,undefined,body,'image/png'),ok),/webp/);
    const broken = {put:async () => null,delete:env.PUBLIC_CLIPS.delete.bind(env.PUBLIC_CLIPS)} as unknown as R2Bucket;
    await assert.rejects(replacePoster({...env,PUBLIC_CLIPS:broken},id,req(),ok),/retained/);
    assert.equal((await clip())?.poster_key,key('poster'));
    assert.equal((await clip())?.pending,null);
    assert.equal(await (await env.PUBLIC_CLIPS.get(key('poster')))?.text(),data);
    await publishClip(env,id);
    const results = await Promise.allSettled([replacePoster(env,id,req(),ok),replacePoster(env,id,req(),ok)]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    const saved = (await clip())!;
    assert.equal(saved.status,'published');
    assert.notEqual(saved.poster_key,key('poster'));
    assert.equal(await env.PUBLIC_CLIPS.head(key('poster')),null);
    assert.equal((await env.PUBLIC_CLIPS.list()).objects.length,variants.length);
    assert.equal(saved.full_key,key('full'));
    assert.equal(saved.preview_key,key('preview'));
    assert.equal(saved.first_key,key('first'));
    assert.equal(await (await env.PUBLIC_CLIPS.get(key('full')))?.text(),data);
    await assert.rejects(replacePoster(env,id,req(),ok),/changed/);
    const version = posterVersion(id,saved.poster_key);
    await assert.rejects(replacePoster(env,id,req(version,'6980'),async () => Response.json({success:false})),/pending/);
    assert.equal((await clip())?.pending,'poster');
    await assert.rejects(changeClip(env,id,'delete',ok),/pending/);
    assert.ok((await retryPoster(env,id,ok)).switched);
    assert.equal((await clip())?.pending,null);
    assert.equal(await env.DB.prepare('SELECT poster_timestamp_ms FROM clips').first('poster_timestamp_ms'),6980);
    await changeClip(env,id,'private',ok);
    const moved = (await clip())!;
    await replacePoster(env,id,req(posterVersion(id,moved.poster_key),'0'),async () => { throw Error('unexpected purge'); });
    assert.equal((await env.PRIVATE_CLIPS.list()).objects.length,variants.length);
    assert.equal((await env.PUBLIC_CLIPS.list()).objects.length,0);
});

test('city assignment, manual time overrides and clearing use original metadata', async t => {
    const {editClip,listAdminClips} = await import('../src/lib/clips/admin.ts');
    const env = await setup(t);
    const {DB} = env;
    await DB.prepare(`UPDATE clips SET source_recorded_at='2026:02:19 01:01:16',source_timezone='+01:00',
        estimated_captured_at='2026-02-19T01:01:16.000' WHERE id=?`).bind(id).run();
    const city = {label:'Chicago, Illinois, United States',zone:'America/Chicago',auto:true};
    const read = async () => (await listAdminClips(DB,new URLSearchParams())).clips[0];
    await assert.rejects(editClip(DB,id,{city:{...city,zone:'Invalid/Zone'}}),/city/);
    await assert.rejects(editClip(DB,id,{city,captured_date:'2026-02-19'}),/preview/);
    await editClip(DB,id,{city});
    const result = await read();
    assert.equal(result.city_label,city.label);
    assert.equal(result.captured_date,'2026-02-18');
    assert.equal(result.captured_time,'18:01:16');
    assert.equal(result.capture_date_confirmed,0);
    await editClip(DB,id,{captured_time:'12:30'});
    assert.equal((await read()).city_auto_time,0);
    await editClip(DB,id,{city:null});
    const cleared = await read();
    assert.equal(cleared.city_label,null);
    assert.equal(cleared.captured_time,'01:01:16');
    assert.equal(cleared.captured_date,'2026-02-19');
    await editClip(DB,id,{city,capture_date_confirmed:true,captured_date:'2026-02-18',captured_time:'18:01:16'});
    await publishClip(env,id);
    const {findClip,listClips} = await import('../src/lib/clips/queries.ts');
    for (const friend of [false,true]) {
        const detail = await findClip(DB,id,friend);
        const list = await listClips(DB,friend);
        assert.equal(detail?.captured_date,'2026-02-18');
        assert.equal(list.clips.length,1);
        assert.equal(detail?.city_label,city.label);
        assert.doesNotMatch(JSON.stringify(detail),/America\/Chicago|city_timezone/);
        assert.doesNotMatch(JSON.stringify(list),/Chicago|city_label|city_timezone/);
    }
});
