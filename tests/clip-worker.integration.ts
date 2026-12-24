import test from 'node:test';
import sharp from 'sharp';
import assert from 'node:assert/strict';
import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { convertV4MiniflareOptions, Miniflare, Response as LocalResponse } from 'miniflare';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { apply, migrate } from './platform.ts';
import { clipAssetKey, mediaPath } from '../src/lib/clips/assets.ts';
import { mime, variants } from '../src/lib/clips/selection.ts';

test('built Astro media and lifecycle routes enforce Worker, Access, Origin and friend boundaries', async t => {
    const root = resolve('dist/server');
    const modules = ['entry.mjs','virtual_astro_middleware.mjs', ...readdirSync(root + '/chunks').filter(f => f.endsWith('.mjs')).map(f => 'chunks/' + f)]
        .map(file => ({type:'ESModule' as const, path:resolve(root,file)}));
    const domain = 'https://archive.test';
    const host = 'admin.test';
    const issuer = 'https://local.cloudflareaccess.com';
    const {publicKey,privateKey} = await generateKeyPair('RS256');
    const jwk = {...await exportJWK(publicKey),kid:'test',alg:'RS256'};
    const jwt = await new SignJWT({email:'owner@example.test'}).setProtectedHeader({alg:'RS256',kid:'test'})
        .setIssuer(issuer).setAudience('admin').setSubject('owner').setExpirationTime('5m').sign(privateKey);
    const salt = '1'.repeat(32);
    const secret = '2'.repeat(64);
    const password = 'pbkdf2-sha256$100000$' + salt + '$'
        + pbkdf2Sync('test',Buffer.from(salt,'hex'),100000,32,'sha256').toString('hex');
    const purged: string[] = [];
    const zone = 'a'.repeat(32);
    const base = {
        // Astro checks the static asset binding when no page route matches.
        serviceBindings: { ASSETS: () => new LocalResponse(null, {status:404}) },
        modules:[{type:'ESModule' as const,path:resolve(root,'usage.mjs'),
            contents:readFileSync('tests/worker-usage.mjs','utf8')}, ...modules], modulesRoot:root, compatibilityDate:'2026-11-23',
        d1Databases:{DB:'local-db'}, r2Buckets:{PUBLIC_CLIPS:'public',PRIVATE_CLIPS:'private', PHOTOS_PUBLIC:'images', PHOTOS_PRIVATE:'private-images'},
        outboundService:async (request: {url:string; text():Promise<string>}) => {
            if (request.url === 'https://api.cloudflare.com/client/v4/zones/' + zone + '/purge_cache') {
                purged.push(...JSON.parse(await request.text()).files);
                return LocalResponse.json({success:true});
            }
            assert.equal(request.url,issuer + '/cdn-cgi/access/certs');
            return LocalResponse.json({keys:[jwk]});
        },
    };
    const mf = new Miniflare(convertV4MiniflareOptions({workers:[
        {...base,name:'archive',bindings:{FRIEND_PASSWORD_HASH:password,SESSION_SECRET:secret,CLIP_CACHE_ORIGIN:domain},
            ratelimits:{FRIEND_LOGIN_LIMIT:{namespace_id:'50501',simple:{limit:5,period:60}}}},
        {...base,name:'admin',routes:['admin.test/*'],bindings:{ADMIN_HOSTNAME:host,CF_ACCESS_TEAM_DOMAIN:issuer,
            CF_ACCESS_AUD:'admin',ALLOW_PRIVATE_PUBLICATION:'true',CLIP_CACHE_ORIGIN:domain,
            CLIP_PURGE_ZONE_ID:zone,CLIP_PURGE_TOKEN:'test-only'}},
    ]}));
    t.after(()=>mf.dispose());
    const db = await mf.getD1Database('DB','archive');
    await migrate(db as unknown as D1Database);
    await apply(db as unknown as D1Database,'tests/fixtures/v1.sql');
    await (await mf.getR2Bucket('PHOTOS_PUBLIC','archive')).put('s','photo');
    await (await mf.getR2Bucket('PHOTOS_PRIVATE','archive')).put('qs','private photo');
    const bucket = await mf.getR2Bucket('PUBLIC_CLIPS','archive');
    const data = '0123456789';
    const checksum = createHash('sha256').update(data).digest('hex');
    const id = 'sample';
    const keys = variants.map(v => clipAssetKey(id,'v1',v));
    for (const v of variants) {
        await bucket.put(clipAssetKey(id,'v1',v),data,{httpMetadata:{contentType:mime[v]}});
    }
    await db.prepare(`INSERT INTO clips (id,status,visibility,source_checksum,source_filename,source_duration_ms,
        selection_start_frame,timestamp_provenance,source_width,source_height,source_fps_num,source_fps_den,
        width,height,fps_num,fps_den,has_audio,encoding_version,verified_at,poster_timestamp_ms,
        full_key,preview_key,poster_key,first_key,full_bytes,preview_bytes,poster_bytes,first_bytes,
        full_checksum,preview_checksum,poster_checksum,first_checksum,captured_date,capture_date_confirmed)
        VALUES (?, 'draft','public',?,'source.mp4',8000,0,'test',1920,1080,50,1,
            1920,1080,50,1,1,'v1',CURRENT_TIMESTAMP,3500,?,?,?,?,10,10,10,10,?,?,?,?,'2026-01-01',1)`)
        .bind(id,checksum,...keys,checksum,checksum,checksum,checksum).run();
    const dispatch = mf.dispatchFetch;
    const path = '/api/admin/clips/' + id;
    const adminUrl = 'https://' + host + path;
    const auth = {'Cf-Access-Jwt-Assertion':jwt};
    async function sitemap(publicClip: boolean, Cookie = '') {
        const response = await dispatch(domain + '/sitemap.xml',{headers:{Cookie}});
        assert.equal(response.status,200);
        const xml = await response.text();
        for (const path of ['/','/calendar','/about','/rolls','/gallery','/rolls/roll','/photos/p','/clips']) {
            assert.ok(xml.includes('https://7seconds.space' + path + '</loc>'),path);
        }
        assert.ok(!xml.includes('/trail</loc>'));
        assert.equal(xml.includes('/clips/sample</loc>'),publicClip);
        assert.ok(!/photos\/[qr]|clip-media|test person|source.mp4/i.test(xml));
    }
    await sitemap(false);
    assert.equal((await dispatch('https://' + host + '/sitemap.xml',{headers:auth})).status,404);
    const photoAdmin = 'https://' + host + '/api/admin/photos';
    assert.equal((await dispatch(photoAdmin)).status,403);
    assert.equal((await dispatch(photoAdmin,{headers:auth})).status,200);
    assert.equal((await dispatch(photoAdmin + '?status=invalid',{headers:auth})).status,400);
    assert.equal(await (await dispatch(domain + '/media/p/s')).text(),'photo');
    assert.equal((await dispatch(domain + '/private-media/q/qs')).status,404);
    const archive = domain + '/clips';
    const detail = archive + '/sample';
    assert.equal((await dispatch(detail)).status,404);
    assert.ok(!/sample|source.mp4/.test(await (await dispatch(archive)).text()));
    const preview = adminUrl + '/preview?variant=full';
    const asset = domain + mediaPath(id,keys[0],'public');
    assert.equal((await dispatch(asset)).status,404);
    assert.equal((await dispatch(domain+path+'/preview',{headers:auth})).status,404);
    assert.equal((await dispatch(preview)).status,403);
    assert.equal((await dispatch(preview,{method:'HEAD',headers:auth})).status,200);
    assert.equal((await dispatch(preview,{headers:{...auth,Range:'bytes=0-2'}})).status,206);
    assert.equal((await dispatch(adminUrl + '/preview?key=arbitrary',{headers:auth})).status,400);
    const mutate = (route:string,method:string,fields:object,origin='https://' + host) =>
        dispatch(adminUrl + route,{method,headers:{...auth, Origin:origin,'Content-Type':'application/json'},
            body:JSON.stringify(fields)});
    const inbox = 'https://' + host + '/api/admin/clips';
    assert.equal((await dispatch(inbox)).status,403);
    assert.equal((await dispatch(domain + '/api/admin/clips',{headers:auth})).status,404);
    const rows = await (await dispatch(inbox,{headers:auth})).json() as {clips:{poster_version:string}[]};
    assert.equal(rows.clips[0].poster_version,'sample.v1');
    assert.equal((await mutate('','PATCH',{people:['Test Person']},domain)).status,403);
    assert.equal((await mutate('','PATCH',{people:['TEST Person'],camera_id:'video',description:'Morning'})).status,200);
    const posterBytes = await sharp({create:{width:640,height:360,channels:3,background:'#ffaa00'}}).webp().toBuffer();
    const upload = (headers:Record<string,string>) => dispatch(adminUrl + '/poster',{
        method:'POST',body:new Uint8Array(posterBytes),headers:{'Content-Type':'image/webp','X-Poster-Time-Ms':'3400',
            'If-Match':'"sample.v1"',...headers},
    });
    assert.equal((await upload({Origin:'https://' + host})).status,403);
    assert.equal((await upload({...auth,Origin:domain})).status,403);
    const saved = await upload({...auth,Origin:'https://' + host});
    assert.equal(saved.status,200,await saved.text());
    assert.equal((await upload({...auth,Origin:'https://' + host})).status,409);
    const photoPatch = await dispatch(photoAdmin + '/p',{method:'PATCH',headers:{...auth,
        Origin:'https://'+host,'Content-Type':'application/json'},body:JSON.stringify({
            description:'Test',date_taken:null,frame_number:'01',roll_id:'roll',people:['Test   PERSON']})});
    assert.equal(photoPatch.status,200,await photoPatch.text());
    assert.equal(await db.prepare('SELECT count(*) n FROM people').first('n'),1);
    assert.equal((await mutate('/publication','POST',{action:'publish'},domain)).status,403);
    const published = await mutate('/publication','POST',{action:'publish'});
    assert.equal(published.status,200,await published.text());
    await sitemap(true);
    const posterKey = await db.prepare('SELECT poster_key FROM clips').first<string>('poster_key');
    const poster = mediaPath(id,posterKey!,'public');
    const previewPath = mediaPath(id,keys[1],'public');
    const usage: Record<string,unknown> = {};
    async function probe(label:string,path:string,range?:string) {
        const response = await dispatch(domain + path,{headers:{'X-Test-Usage':'1',...(range ? {Range:range} : {})}});
        assert.equal(response.status,range ? 206 : 200,label);
        const counts = JSON.parse(response.headers.get('X-Test-Usage')!);
        usage[label] = counts;
        assert.ok(counts.queries > 0,label);
        if (path.startsWith('/clip-media/')) {
            assert.equal(response.headers.get('X-Robots-Tag'),'noindex');
            assert.deepEqual(counts,{queries:1,rows:1,gets:1});
        }
        return response.text();
    }
    const home = await dispatch(domain + '/', {redirect:'manual'});
    assert.equal(home.status, 200);
    const homepage = await home.text();
    assert.ok(homepage.includes('id="trail"'));
    assert.ok(homepage.includes('"@type":"WebSite"'));
    assert.ok(!(await (await dispatch(domain + '/rolls')).text()).includes('"@type":"WebSite"'));
    const adminHome = await dispatch('https://' + host + '/', {headers:auth, redirect:'manual'});
    assert.equal(adminHome.status, 302);
    assert.equal(adminHome.headers.get('Location'), '/admin');
    assert.equal((await dispatch(domain + '/trail', {redirect:'manual'})).status, 404);
    assert.equal((await dispatch('https://' + host + '/api/trail', {headers:auth})).status, 404);
    const sample = await dispatch(domain + '/api/trail');
    assert.equal(sample.headers.get('Cache-Control'), 'no-store');
    const publicPhoto = {kind:'photo', id:'p', src:'/media/p/s'};
    assert.deepEqual(await sample.json(), [publicPhoto, {kind:'clip', id, src:poster, preview:previewPath}]);
    // Grow a temporary public catalogue and verify reads stay bounded.
    for (const size of [100, 1200]) {
        await db.prepare(`INSERT INTO photos(id,checksum,status,visibility,published_at,width,height,small_key,medium_key,large_key)
            WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n<?)
            SELECT 'bench-'||n,'bench-'||n,'published','public',CURRENT_TIMESTAMP,480,320,'s','m','l' FROM ids`).bind(size).run();
        const label = 'trail-' + size;
        const items = JSON.parse(await probe(label, '/api/trail'));
        assert.equal(items.length, 40);
        assert.equal(new Set(items.map((item: {id:string}) => item.id)).size, 40);
        assert.ok((usage[label] as {rows:number}).rows < 160);
        await db.prepare("DELETE FROM photos WHERE id LIKE 'bench-%'").run();
    }
    const calendar = await probe('calendar','/calendar');
    assert.ok(calendar.includes('rel="canonical" href="https://7seconds.space/calendar"'));
    assert.ok(calendar.includes(poster) && calendar.includes('1 clip'));
    assert.equal(calendar.match(/<time /g)?.length,365);
    assert.ok(!calendar.includes('/media/p/'));
    await db.prepare(`UPDATE photos SET date_taken = CASE id WHEN 'p' THEN '2026-01-01T23:59:00-06:00'
        WHEN 'q' THEN '2024-02-29' ELSE '2027-05-01' END`).run();
    const mixed = await (await dispatch(domain + '/calendar')).text();
    assert.ok(mixed.includes('1 photo, 1 clip') && mixed.includes('fromDate=2026-01-01&amp;toDate=2026-01-01'));
    assert.ok(!mixed.includes('?year=2024') && !mixed.includes('?year=2027'));
    const searchPage = await probe('gallery','/gallery');
    assert.match(searchPage, /<a href="\/calendar">Calendar view<\/a>\s*<a [^>]*>Newest first<\/a>/);
    assert.ok(!calendar.includes('href="/calendar"'));
    await probe('photo','/photos/p');
    await probe('grid','/clips');
    await probe('poster',poster);
    await probe('first',mediaPath(id,keys[3],'public'));
    await probe('hover',previewPath);
    await probe('detail','/clips/sample');
    for (const label of ['range','replay']) {
        assert.equal(await probe(label,mediaPath(id,keys[0],'public'),'bytes=2-5'),'2345');
    }
    t.diagnostic('Usage ' + JSON.stringify(usage));
    assert.equal(await (await dispatch(asset)).text(),data);
    assert.equal(await (await dispatch(asset,{headers:{Range:'bytes=2-5'}})).text(),'2345');
    const head = await dispatch(asset,{method:'HEAD',headers:{Range:'bytes=-3'}});
    assert.equal(head.status,206);
    assert.equal(head.headers.get('Content-Range'),'bytes 7-9/10');
    assert.equal((await dispatch(asset.replace(domain,'https://' + host))).status,404);
    const months = await (await dispatch(archive)).text();
    assert.ok(months.includes('href="/clip-months/2026-01"'));
    const grid = await (await dispatch(domain + '/clip-months/2026-01')).text();
    assert.ok(grid.includes('January 2026') && grid.includes('href="/clips/sample?month=2026-01"'));
    assert.ok(grid.includes('data-preview-start="3.4"'));
    assert.ok(grid.includes('data-preview=') && grid.includes('loading="lazy"'));
    assert.ok(!/<video|full.mp4|Morning|test person|source.mp4/i.test(grid));
    const page = await (await dispatch(detail + '?after=sample')).text();
    assert.ok(page.includes('Morning') && page.includes('href="/clips?after=sample"'));
    assert.ok(page.includes('og:image') && /<video[^>]*preload="none"/.test(page) && page.includes('playsinline'));
    assert.ok(!/test person|source.mp4|<video[^>]*(autoplay|muted|loop)/i.test(page));
    assert.equal((await dispatch(detail.replace(domain,'https://' + host),{headers:auth})).status,404);
    assert.ok(page.includes('poster="' + mediaPath(id,keys[3],'public') + '"'));
    assert.ok(grid.includes(poster) && !grid.includes('first.webp'));
    await db.prepare('UPDATE clips SET first_key=NULL,first_checksum=NULL,first_bytes=NULL WHERE id=?').bind(id).run();
    const legacyPage = await (await dispatch(detail)).text();
    assert.ok(legacyPage.includes('poster="' + poster + '"'));
    assert.equal((await dispatch(domain + mediaPath(id,keys[3],'public'))).status,404);
    await db.prepare('UPDATE clips SET first_key=?,first_checksum=?,first_bytes=10 WHERE id=?').bind(keys[3],checksum,id).run();
    assert.ok(page.includes('content="https://7seconds.space' + poster + '"'));
    assert.ok(page.includes('rel="canonical" href="https://7seconds.space/clips/sample"'));
    assert.ok(page.includes('aria-describedby="clip-description"'));
    for (const path of ['/rolls','/rolls?view=canisters','/rolls/roll','/gallery?color=white','/gallery?camera=camera','/privacy']) {
        const response = await dispatch(domain + path);
        assert.equal(response.status,200,path);
        const html = await response.text();
        assert.ok(!/test person|private-media|photos\/q/i.test(html),path);
        if (path.startsWith('/gallery')) assert.ok(html.includes('/photos/p'),path);
    }
    const moved = await mutate('/visibility','PATCH',{visibility:'private'});
    assert.equal(moved.status,200,await moved.text());
    assert.ok(purged.includes(asset));
    await sitemap(false);
    for (const path of [poster,previewPath,mediaPath(id,keys[3],'public')]) {
        assert.equal((await dispatch(domain + path)).status,404);
    }
    assert.equal((await dispatch(asset,{headers:{'If-None-Match':'*'}})).status,404);
    const key = await db.prepare('SELECT full_key FROM clips').first<string>('full_key');
    const privateUrl = domain + mediaPath(id,key!,'private');
    const login = await dispatch(domain+'/api/friends/login',{method:'POST',redirect:'manual',
        headers:{Origin:domain,'Content-Type':'application/x-www-form-urlencoded'}, body:'password=test'});
    const cookie = login.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    await sitemap(false,cookie);
    // Even signed-in visitors only receive public trail assets.
    const friendTrail = await dispatch(domain + '/api/trail', {headers:{Cookie:cookie}});
    assert.deepEqual(await friendTrail.json(), [publicPhoto]);
    const leap = await dispatch(domain + '/calendar',{headers:{Cookie:cookie}});
    assert.equal(leap.headers.get('Cache-Control'),'private, no-store');
    const february = await leap.text();
    assert.equal(february.match(/<time /g)?.length,335);
    assert.ok(!february.includes('datetime="2024-01-'));
    const later = await (await dispatch(domain + '/calendar?year=2026',{headers:{Cookie:cookie}})).text();
    assert.ok(later.includes('?year=2024') && later.includes('datetime="2026-01-01"'));
    assert.ok(february.includes('/private-media/q/qs') && february.includes('February 29, 2024, 1 photo'));
    assert.ok(february.includes('?year=2026'));
    const friendsGallery = await dispatch(domain + '/gallery',{headers:{Cookie:cookie}});
    assert.equal(friendsGallery.headers.get('Cache-Control'),'private, no-store');
    const gallery = await friendsGallery.text();
    assert.ok(gallery.includes('/photos/q') && /test person/i.test(gallery));
    const expired = await new SignJWT({}).setProtectedHeader({alg:'HS256'}).setAudience('film-archive-friends')
        .setIssuedAt(10).setExpirationTime(20).sign(createHmac('sha256',Buffer.from(secret,'hex')).update(password).digest());
    const range = {Range:'bytes=-2',Cookie:cookie};
    assert.equal(await (await dispatch(domain + '/private-media/q/qs',{headers:{Cookie:cookie}})).text(),'private photo');
    assert.ok(!/sample|private-clip-media|Morning/.test(await (await dispatch(archive + '?after=sample')).text()));
    for (const url of [archive,detail]) {
        const response = await dispatch(url,{headers:{Cookie:cookie}});
        assert.equal(response.status,200);
        assert.equal(response.headers.get('Cache-Control'),'private, no-store');
        assert.equal(response.headers.get('X-Robots-Tag'),'noindex');
        const html = await response.text();
        assert.ok(html.includes('/private-clip-media/sample/') && !html.includes('og:image'));
        assert.equal(/People:<\/dt>\s*<dd[^>]*>\s*<form[^>]*>\s*<button[^>]*name="person"[^>]*>Test<\/button>/i.test(html),url === detail);
        assert.ok(!/test person/i.test(html));
    }
    const privateKeys = await db.prepare('SELECT poster_key,preview_key,full_key,first_key FROM clips WHERE id=?')
        .bind(id).first<Record<string,string>>();
    const privateAssets = Object.values(privateKeys!).map(key => domain + mediaPath(id,key,'private'));
    for (const url of privateAssets) {
        const response = await dispatch(url,{headers:range});
        assert.equal(response.status,206);
        assert.equal(response.headers.get('Cache-Control'),'private, no-store');
        assert.equal((await response.arrayBuffer()).byteLength,2);
    }
    const friend = await dispatch(privateUrl,{headers:range});
    assert.equal(friend.headers.get('Cache-Control'),'private, no-store');
    assert.equal(await friend.text(),'89');
    assert.equal((await dispatch(preview,{headers:range})).status,403);
    const logout = await dispatch(domain+'/api/friends/logout',{method:'POST',redirect:'manual',
        headers:{Origin:domain,Cookie:cookie}});
    assert.match(logout.headers.get('set-cookie') ?? '',/Max-Age=0|Expires=Thu, 01 Jan 1970/i);
    for (const Cookie of ['', '__Host-film_archive_friend=' + expired]) {
        const locked = await dispatch(detail,{headers:{Cookie},redirect:'manual'});
        assert.equal(locked.status,302);
        assert.equal(locked.headers.get('location'),'/friends?clip=sample');
        for (const url of privateAssets) {
            const response = await dispatch(url,{headers:{...range,Cookie}});
            assert.equal(response.status,404);
            assert.equal((await response.arrayBuffer()).byteLength,0);
        }
        const denied = await dispatch(privateUrl,{method:'HEAD',headers:{...range,Cookie,'If-None-Match':'*'}});
        assert.equal(denied.status,404);
    }
    assert.equal((await mutate('/publication','POST',{action:'archive'})).status,200);
    assert.equal((await dispatch(detail,{headers:{Cookie:cookie}})).status,404);
    assert.equal((await dispatch(privateUrl,{headers:range})).status,404);
    assert.equal((await mutate('','DELETE',{})).status,200);
    assert.equal(await (await dispatch(domain + '/media/p/s')).text(),'photo');
});
