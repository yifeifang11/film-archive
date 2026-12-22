import test from 'node:test';
import { sampleTrail } from '../src/lib/gallery/trail-media.ts';
import assert from 'node:assert/strict';
import { apply, localPlatform, migrate } from './platform.ts';
import { clipNeighbor, clipPeople, findClip, listClips, sampleClipMonths } from '../src/lib/clips/queries.ts';
import { clipAssetKey, publishedAsset } from '../src/lib/clips/assets.ts';

const hash = 'a'.repeat(64);

function reserve(db: D1Database, id: string, frame: number, visibility = 'public') {
    return db.prepare(`INSERT INTO clips (id, source_checksum, source_filename, source_duration_ms,
        selection_start_frame, timestamp_provenance, source_width, source_height,
        source_fps_num, source_fps_den, visibility)
        VALUES (?, ?, 'canon.mp4', 10000, ?, 'unknown', 1920, 1080, 50, 1, ?)`)
        .bind(id, hash, frame, visibility);
}

function draft(db: D1Database, id: string) {
    return db.prepare(`UPDATE clips SET status='draft', width=1920, height=1080, fps_num=50, fps_den=1,
        has_audio=1, encoding_version='v1', poster_timestamp_ms=3500, verified_at=CURRENT_TIMESTAMP,
        full_key=?, preview_key=?, poster_key=?, full_bytes=3000, preview_bytes=300, poster_bytes=30,
        full_checksum=?, preview_checksum=?, poster_checksum=? WHERE id=?`)
        .bind(clipAssetKey(id,'v1','full'), clipAssetKey(id,'v1','preview'), clipAssetKey(id,'v1','poster'),
            hash, hash, hash, id);
}

function publish(db: D1Database, id: string, time: string | null = '10:00:00') {
    return db.prepare(`UPDATE clips SET status='published', published_at=CURRENT_TIMESTAMP,
        captured_date='2026-01-01', captured_time=?, capture_date_confirmed=1 WHERE id=?`).bind(time,id);
}

test('fresh D1 enforces identity, timing, verified assets, capture date and durable operations', async t => {
    const platform = await localPlatform();
    t.after(() => platform.dispose());
    const db = platform.env.DB;
    await migrate(db);
    await reserve(db,'a',150).run();
    await assert.rejects(reserve(db,'b',150,'private').run(), /UNIQUE/);
    await assert.rejects(reserve(db,'c',151).run(), /CHECK/);
    await assert.rejects(reserve(db,'c',0,'unknown').run(), /CHECK/);
    for (const change of ["status='draft'", "duration_ms=6999", "captured_date='2026-02-30'",
        "source_filename='../source.mp4'", "captured_time='24:00:00'", "poster_timestamp_ms=7000"]) {
        await assert.rejects(db.prepare('UPDATE clips SET ' + change).run(), /CHECK/);
    }
    await assert.rejects(publish(db,'a').run(), /CHECK/);
    await draft(db,'a').run();
    await assert.rejects(db.prepare("UPDATE clips SET status='published', published_at=CURRENT_TIMESTAMP").run(), /CHECK/);
    await publish(db,'a').run();
    await assert.rejects(db.prepare('UPDATE clips SET poster_key=NULL').run(), /CHECK/);
    const operation = db.prepare(`INSERT INTO clip_storage_operations
        (clip_id,target,prior_status,prior_visibility,old_keys) VALUES ('a','delete','published','public','{}')`);
    await operation.run();
    await assert.rejects(operation.run(), /UNIQUE/);
    await assert.rejects(db.prepare('DELETE FROM clips').run(), /FOREIGN KEY/);
});

test('authorized projections, keyset pages, neighbors, assets, catalog and revision', async t => {
    const platform = await localPlatform();
    t.after(() => platform.dispose());
    const db = platform.env.DB;
    await migrate(db,1,9);
    await apply(db,'tests/fixtures/v1.sql');
    await migrate(db,10);
    const revision = () => db.prepare('SELECT revision FROM public_sitemap_revision').first('revision');
    await db.batch([reserve(db,'a',0),reserve(db,'b',1,'private'),reserve(db,'c',2),reserve(db,'d',3),
        ...['a','b','c','d'].map(id => draft(db,id)), publish(db,'a',null),publish(db,'b'),publish(db,'c'),
        db.prepare("UPDATE clips SET camera_id='video' WHERE id='c'"),
        db.prepare("INSERT INTO clip_people VALUES ('c','person'),('d','person')")]);
    assert.equal(await revision(),3);
    await assert.rejects(db.prepare("DELETE FROM cameras WHERE id='video'").run(), /FOREIGN KEY/);
    const page = await listClips(db,false);
    assert.deepEqual(page.clips.map(c=>c.id), ['c','a']);
    assert.deepEqual((await listClips(db,true)).clips.map(c=>c.id), ['c','b','a']);
    assert.equal(await clipNeighbor(db,false,page.clips[0],'older'),'a');
    assert.equal(await clipNeighbor(db,true,page.clips[0],'older'),'b');
    assert.equal(await clipNeighbor(db,true,page.clips[1],'newer'),'b');
    assert.equal(await findClip(db,'b',false),null);
    assert.equal(await findClip(db,'d',true),null);
    const detail = await findClip(db,'c',false);
    assert.equal(detail?.camera,'Canon B');
    assert.ok(detail && !('source_filename' in detail) && !('people' in detail));
    assert.deepEqual(await clipPeople(db,'c',false),[]);
    assert.deepEqual(await clipPeople(db,'c',true),[{id:'person',firstName:'Test'}]);
    assert.deepEqual(await clipPeople(db,'d',true),[]);
    for (const variant of ['full','preview','poster'] as const) {
        const key = (id: string) => clipAssetKey(id,'v1',variant);
        assert.ok(await publishedAsset(db,'c',key('c'),'public',false));
        assert.ok(await publishedAsset(db,'b',key('b'),'private',true));
        assert.equal(await publishedAsset(db,'b',key('b'),'private',false),null);
        assert.equal(await publishedAsset(db,'b',key('b'),'public',true),null);
        assert.equal(await publishedAsset(db,'d',key('d'),'public',true),null);
        assert.equal(await publishedAsset(db,'c',key('c').replace('v1','v2'),'public',false),null);
    }
    assert.throws(()=>clipAssetKey('c','..','poster'));
    await db.prepare("UPDATE clips SET visibility='private' WHERE id='c'").run();
    assert.equal(await revision(),4);
    await db.prepare("DELETE FROM clips WHERE id IN ('a','c')").run();
    assert.equal(await revision(),5);
    assert.equal(await db.prepare('SELECT count(*) AS n FROM clip_people').first('n'),1);
    assert.equal(await db.prepare('SELECT count(*) AS n FROM photo_people').first('n'),1);
    await db.batch(Array.from({length:26}, (_,i) => {
        const id = 'p' + i;
        return [reserve(db,id,i+4), draft(db,id), publish(db,id)];
    }).flat());
    const first = await listClips(db,false);
    assert.equal(first.clips.length,24);
    assert.ok(first.hasNext);
    const second = await listClips(db,false,first.clips.at(-1));
    assert.equal(second.hasNext,false);
    assert.equal(await clipNeighbor(db,false,first.clips[23],'newer',23),null);
    assert.equal(await clipNeighbor(db,false,second.clips[0],'newer',23),first.clips[0].id);
    assert.equal(new Set([...first.clips,...second.clips].map(c=>c.id)).size,26);

    await db.prepare("UPDATE clips SET captured_date='2026-01-02' WHERE id='p0'").run();
    await db.prepare("UPDATE clips SET captured_time='08:00:00' WHERE id='p9'").run();
    const january = await listClips(db,false,undefined,'2026-01');
    const rest = await listClips(db,false,january.clips.at(-1),'2026-01');
    const ids = [...january.clips,...rest.clips].map(c=>c.id);
    assert.equal(ids[0],'p9');
    assert.equal(ids.at(-1),'p0');
    assert.equal(new Set(ids).size,26);
    assert.equal(ids.length,26);
    assert.equal(await clipNeighbor(db,false,january.clips[23],'newer',0,'2026-01'),rest.clips[0].id);
    assert.equal(await clipNeighbor(db,false,rest.clips[0],'older',0,'2026-01'),january.clips[23].id);
});

test('public and admin environments isolate all four local buckets', async () => {
    for (const environment of [undefined, 'admin'] as const) {
        const platform = await localPlatform(environment);
        try {
            const {PUBLIC_CLIPS,PRIVATE_CLIPS,PHOTOS_PUBLIC,PHOTOS_PRIVATE} = platform.env;
            await PUBLIC_CLIPS.put('probe','local');
            assert.ok(await PUBLIC_CLIPS.head('probe'));
            for (const bucket of [PRIVATE_CLIPS,PHOTOS_PUBLIC,PHOTOS_PRIVATE]) {
                assert.equal(await bucket.head('probe'),null);
            }
        } finally {
            await platform.dispose();
        }
    }
});

test('archive, neighbor and asset lookups use indexed searches without temporary sorts', async t => {
    const platform = await localPlatform();
    t.after(() => platform.dispose());
    const db = platform.env.DB;
    await migrate(db);
    const position = { id: 'a', captured_date: '2026-01-01', captured_time: null };
    // Record the exact SQL and parameters used by the helpers, including cursor predicates.
    const queries: { sql: string; params: unknown[] }[] = [];
    const traced = {
        prepare(sql: string) {
            return {
                bind(...params: unknown[]) {
                    queries.push({ sql, params });
                    return db.prepare(sql).bind(...params);
                },
            };
        },
    } as D1Database;
    for (const friend of [false,true]) {
        await listClips(traced,friend);
        await listClips(traced,friend,position);
        await clipNeighbor(traced,friend,position,'older');
        await clipNeighbor(traced,friend,position,'newer');
        await publishedAsset(traced,'a','clips/a/v1/full.mp4',friend ? 'private' : 'public',friend);
        assert.equal(queries.length,5);
        for (const {sql,params} of queries.splice(0)) {
            const { results } = await db.prepare('EXPLAIN QUERY PLAN ' + sql).bind(...params).all<{detail:string}>();
            const plan = results.map(row => row.detail).join(' ');
            assert.match(plan,/SEARCH clips USING/);
            assert.doesNotMatch(plan,/SCAN clips|TEMP B-TREE/);
            if (sql.includes('ORDER BY')) assert.ok(plan.includes(friend ? 'clips_friend_idx' : 'clips_public_idx'),plan);
        }
    }
});

test('month samples backfill, stay distinct and follow privacy, moves and removal', async t => {
    const platform = await localPlatform();
    t.after(() => platform.dispose());
    const db = platform.env.DB;
    await migrate(db,1,16);
    for (const [i,id] of ['a','b','c','d','e','f'].entries()) {
        await db.batch([reserve(db,id,i,i === 5 ? 'private' : 'public'), draft(db,id), publish(db,id)]);
    }
    await migrate(db,17);
    async function check(friend: boolean, expected: Record<string,number>) {
        const months = await sampleClipMonths(db,friend);
        assert.deepEqual([...months.keys()],Object.keys(expected));
        for (const [month, clips] of months) {
            const count = expected[month];
            assert.equal(clips.length,count <= 2 ? 1 : Math.min(count,4));
            assert.equal(new Set(clips.map(c => c.id)).size,clips.length);
            assert.ok(clips.every(c => c.total === count && (friend || c.visibility === 'public')));
        }
    }
    await check(false,{'2026-01':5});
    await check(true,{'2026-01':6});
    await db.prepare("UPDATE clips SET visibility='private' WHERE id='a'").run();
    await db.prepare("UPDATE clips SET captured_date='2026-02-01' WHERE id='b'").run();
    await check(false,{'2026-02':1,'2026-01':3});
    await check(true,{'2026-02':1,'2026-01':5});
    await db.prepare("DELETE FROM clips WHERE id IN ('b','c')").run();
    await check(false,{'2026-01':2});
    await db.prepare("UPDATE clips SET status='archived' WHERE visibility='public'").run();
    await check(false,{});
    await check(true,{'2026-01':2});
    await db.batch([reserve(db,'g',7),draft(db,'g'),publish(db,'g')]);
    await check(false,{'2026-01':1});
    await check(true,{'2026-01':3});
});

test('public trail slots backfill, compact and fill shortages across both media kinds', async t => {
    const platform = await localPlatform();
    t.after(() => platform.dispose());
    const db = platform.env.DB;
    await migrate(db, 1, 18);
    await apply(db, 'tests/fixtures/v1.sql');
    for (let i = 0; i < 12; i++) {
        const id = 'clip' + i;
        await db.batch([reserve(db, id, i), draft(db, id), publish(db, id)]);
    }
    await migrate(db, 19);

    async function check(photos: number, clips: number) {
        const rows = await sampleTrail(db);
        assert.equal(rows.filter(row => row.kind === 'photo').length, photos);
        assert.equal(rows.filter(row => row.kind === 'clip').length, clips);
        assert.equal(new Set(rows.map(row => row.kind + row.id)).size, photos + clips);
        const { results } = await db.prepare(`
            SELECT t.kind FROM trail_totals t LEFT JOIN trail_slots s USING(kind)
            GROUP BY t.kind HAVING count(slot) <> total OR coalesce(max(slot),0) <> total
        `).all();
        assert.deepEqual(results, []);
        return rows;
    }
    assert.equal((await check(1, 12))[0].id, 'p');
    await db.prepare(`INSERT INTO photos(id,checksum,status,visibility,published_at,width,height,small_key,medium_key,large_key)
        WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n<50)
        SELECT 'p'||n,'hash'||n,'published','public',CURRENT_TIMESTAMP,480,320,'s','m','l' FROM ids`).run();
    await check(30, 10);
    await db.prepare("UPDATE clips SET visibility='private' WHERE id IN ('clip1','clip4')").run();
    await db.prepare("DELETE FROM clips WHERE id='clip3'").run();
    const mixed = await check(31, 9);
    assert.ok(!mixed.some(row => ['clip1','clip4','clip3'].includes(row.id)));
    await db.prepare("UPDATE clips SET status='archived'").run();
    await check(40, 0);
    await db.prepare("DELETE FROM photos WHERE id<>'q'").run();
    await check(0, 0);
    await db.prepare("UPDATE photos SET visibility='public' WHERE id='q'").run();
    await db.batch([reserve(db, 'new', 15), draft(db, 'new'), publish(db, 'new')]);
    assert.deepEqual((await check(1, 1)).map(row => row.id), ['q', 'new']);
});
