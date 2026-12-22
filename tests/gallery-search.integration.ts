import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pbkdf2Sync } from 'node:crypto';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { apply, migrate } from './platform.ts';

test('built gallery mixes only authorized media and keeps filters across pages and details', async t => {
    const root = resolve('dist/server');
    const modules = ['entry.mjs','virtual_astro_middleware.mjs', ...readdirSync(root + '/chunks')
        .filter(f => f.endsWith('.mjs')).map(f => 'chunks/' + f)]
        .map(file => ({ type: 'ESModule' as const, path: resolve(root,file) }));
    const origin = 'https://archive.test';
    const salt = '1'.repeat(32);
    const mf = new Miniflare(convertV4MiniflareOptions({
        modules, modulesRoot: root, compatibilityDate: '2026-11-23', d1Databases: { DB: 'gallery' },
        bindings: { SESSION_SECRET: '2'.repeat(64), FRIEND_PASSWORD_HASH: 'pbkdf2-sha256$100000$' + salt + '$'
            + pbkdf2Sync('test',Buffer.from(salt,'hex'),100000,32,'sha256').toString('hex') },
        ratelimits: { FRIEND_LOGIN_LIMIT: { namespace_id: '50501', simple: { limit: 6, period: 60 } } },
    }));
    t.after(() => mf.dispose());
    const db = await mf.getD1Database('DB') as unknown as D1Database;
    await migrate(db);
    await apply(db,'tests/fixtures/v1.sql');
    await db.prepare("UPDATE photos SET date_taken='2026-01-02', description='Morning'").run();
    for (const [i,id] of ['early','late','hidden','draft'].entries()) {
        await db.prepare(`INSERT INTO clips (id,status,visibility,source_checksum,source_filename,source_duration_ms,
            selection_start_frame,timestamp_provenance,source_width,source_height,source_fps_num,source_fps_den,
            width,height,fps_num,fps_den,has_audio,encoding_version,verified_at,poster_timestamp_ms,
            full_key,preview_key,poster_key,full_bytes,preview_bytes,poster_bytes,full_checksum,preview_checksum,
            poster_checksum,captured_date,capture_date_confirmed,published_at,camera_id,description)
            VALUES (?1,?2,?3,?4,'source.mp4',8000,0,'test',1920,1080,50,1,1920,1080,50,1,1,'v1',
                CURRENT_TIMESTAMP,3500,?1||'/full.mp4',?1||'/preview.mp4',?1||'/poster.webp',
                10,10,10,?4,?4,?4,?5,1,CURRENT_TIMESTAMP,'video','Morning')`)
            .bind(id,id === 'draft' ? 'draft' : 'published',id === 'hidden' ? 'private' : 'public',
                String(i).repeat(64),i ? '2026-01-03' : '2026-01-01').run();
    }
    await db.prepare(`UPDATE clips SET city_label = CASE id
        WHEN 'early' THEN 'Paris, France' WHEN 'late' THEN 'Montréal, Canada'
        WHEN 'hidden' THEN 'Private City' ELSE 'Draft City' END`).run();
    async function get(path: string, Cookie = '') {
        const res = await mf.dispatchFetch(origin + path,{headers:{Cookie}});
        assert.equal(res.status,200,path);
        return res.text();
    }
    const ids = (html: string) => [...html.matchAll(/<li[^>]* id="(?:photo|clip)-([^"]+)"/g)].map(m=>m[1]);
    // A camera used for public photos and private clips is dual-use only for friends.
    await db.prepare("UPDATE clips SET camera_id='camera' WHERE id='hidden'").run();
    const plain = await get('/gallery');
    assert.match(plain, /value="camera" data-media="photos"/);
    assert.match(plain, /value="video" data-media="clips"/);
    assert.ok(plain.includes('/photos/p') && plain.includes('Canon B') && plain.includes('data-preview='));
    assert.ok(plain.indexOf('id="clip-late"') < plain.indexOf('/photos/p') && plain.indexOf('/photos/p') < plain.indexOf('id="clip-early"'));
    assert.match(plain,/href="\/clips\/late\?from=gallery"/);
    assert.match(await get('/clips/late?from=gallery'),/href="\/gallery#clip-late"/);
    assert.ok(plain.includes('Paris, France') && !/Private City|Draft City/.test(plain));
    const location = await get('/gallery?location=Paris%2C+France');
    assert.deepEqual(ids(location),['early']);
    assert.match(location,/location=Paris%2C\+France&amp;media=clips/);
    assert.deepEqual(ids(await get('/gallery?location=Paris%2C+France&fromDate=2026-01-02')),[]);
    assert.deepEqual(ids(await get('/gallery?location=Private+City')),[]);
    const detail = await get('/clips/early');
    for (const [field, value] of Object.entries({location:'Paris, France',camera:'video',fromDate:'2026-01-01',toDate:'2026-01-01'})) {
        assert.ok(detail.includes('name="' + field + '" value="' + value + '"'),field);
    }
    assert.ok(!detail.includes('name="person"'));
    assert.match(await get('/clips/early?location=Paris%2C+France'),/location=Paris%2C\+France&amp;media=clips#clip-early/);
    const mixed = await get('/gallery?q=morning');
    assert.deepEqual(ids(mixed),['late','p','early']);
    assert.match(mixed,/noindex/);
    assert.ok(!mixed.includes('Test Person') && mixed.includes('data-preview-start="3.5"'));
    assert.deepEqual(ids(await get('/gallery?media=all&sort=oldest')),['early','p','late']);
    assert.deepEqual(ids(await get('/gallery?media=clips&toDate=2026-01-02')),['early']);
    assert.deepEqual(ids(await get('/gallery?camera=video')),['late','early']);
    for (const filter of ['media=photos','film=film','roll=roll','color=white']) {
        assert.deepEqual(ids(await get('/gallery?' + filter)),['p']);
    }
    assert.match(await get('/clips/late?q=morning'),/href="\/gallery\?q=morning#clip-late"/);
    assert.match(await get('/photos/p?q=morning'),/href="\/gallery\?q=morning#photo-p"/);
    const person = 'bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb';
    await db.prepare("INSERT INTO people VALUES (?, 'Clip Person', 'clip person')").bind(person).run();
    await db.prepare("INSERT INTO clip_people VALUES ('hidden', ?)").bind(person).run();
    const signIn = (query = '', password = 'test') => mf.dispatchFetch(origin + '/api/friends/login' + query, {
        method: 'POST', redirect: 'manual', headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'password=' + password,
    });
    for (const [path,query] of [['/photos/q','photo=q'],['/clips/hidden','clip=hidden']]) {
        const locked = await mf.dispatchFetch(origin + path, {redirect:'manual'});
        assert.equal(locked.status,302);
        assert.equal(locked.headers.get('location'),'/friends?' + query);
        assert.equal(locked.headers.get('cache-control'),'private, no-store');
        assert.equal(locked.headers.get('x-robots-tag'),'noindex');
        assert.equal(await locked.text(),'');
        const form = await get('/friends?' + query);
        assert.ok(form.includes('action="/api/friends/login?' + query + '"'));
        const wrong = await signIn('?' + query,'wrong');
        assert.equal(wrong.headers.get('location'),'/friends?error=password&' + query);
        assert.ok((await get(wrong.headers.get('location')!)).includes('action="/api/friends/login?' + query + '"'));
        const success = await signIn('?' + query);
        assert.equal(success.status,303);
        assert.equal(success.headers.get('location'),path);
        const session = success.headers.get('set-cookie')?.split(';')[0];
        assert.ok(session);
        assert.ok((await get(path,session)).includes('private-'));
    }
    for (const path of ['/photos/missing','/clips/missing','/photos/r','/clips/draft','/private-media/q/qs',
        '/private-clip-media/hidden/hidden/full.mp4']) {
        assert.equal((await mf.dispatchFetch(origin+path,{redirect:'manual'})).status,404,path);
    }
    const invalid = await signIn('?clip=%2F%2Fexample.com&photo=..&returnTo=https://example.com');
    assert.equal(invalid.headers.get('location'),'/gallery');
    const login = await signIn();
    const limited = await signIn('?clip=hidden');
    assert.equal(limited.headers.get('location'),'/friends?error=limited&clip=hidden');
    assert.equal(login.headers.get('location'),'/gallery');
    const cookie = login.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    const privateDetail = await get('/clips/hidden',cookie);
    assert.ok(privateDetail.includes('name="person" value="' + person + '"') && !privateDetail.includes('Clip Person'));
    const city = await get('/gallery?location=Private+City',cookie);
    assert.match(city, /value="camera" data-media="all"/);
    assert.deepEqual(ids(city),['hidden']);
    assert.ok(city.includes('Private City') && !city.includes('Draft City'));
    const tagged = await get('/gallery?person=' + person,cookie);
    assert.deepEqual(ids(tagged),['hidden']);
    assert.match(tagged,/Clip Person/);
    assert.deepEqual(ids(await get('/gallery?media=clips',cookie)),['late','hidden','early']);
    await db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<23)
        INSERT INTO photos(id,visibility,status,checksum,width,height,small_key,medium_key,large_key,published_at,date_taken)
        SELECT 'p'||i,'public','published','x'||i,800,600,'s'||i,'m'||i,'l'||i,CURRENT_TIMESTAMP,'2026-01-02' FROM n`).run();
    const first = await get('/gallery?media=all');
    assert.equal(ids(first).length,24);
    assert.match(first,/media=all&amp;page=2/);
    const second = ids(await get('/gallery?media=all&page=2'));
    assert.equal(second.at(-1),'early');
    assert.equal(new Set([...ids(first),...second]).size,26);
});
