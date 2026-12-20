import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, localPlatform, migrate } from './platform.ts';

test('populated photography upgrade preserves rows, frame order, tags and sitemap triggers', async t => {
    const platform = await localPlatform();
    t.after(() => platform.dispose());
    const db = platform.env.DB;
    await migrate(db, 1, 9);
    await apply(db, 'tests/fixtures/v1.sql');
    const snapshot = async () => Promise.all([
        'photos','rolls','people','photo_people','photo_colors','cameras','film_stocks',
        'public_sitemap_revision','photo_storage_operations',
    ].map(async table => (await db.prepare('SELECT ' + (table === 'rolls'
        ? 'id,name,camera_id,film_stock_id,date_loaded,date_finished,description' : '*') + ' FROM ' + table + ' ORDER BY 1').all()).results));
    const before = await snapshot();
    await migrate(db, 10);
    assert.deepEqual(await snapshot(), before);
    const frames = await db.prepare(`SELECT id FROM photos WHERE status='published'
        ORDER BY frame_missing, frame_value, frame_padding, id`).all();
    assert.deepEqual(frames.results, [{id:'q'}, {id:'p'}]);
    await db.prepare("UPDATE photos SET visibility='private' WHERE id='p'").run();
    assert.equal(await db.prepare('SELECT revision FROM public_sitemap_revision').first('revision'), 2);
    assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
});

test('roll statistics backfill and follow publication, privacy, dates, roll moves and deletion', async t => {
    const platform = await localPlatform();
    t.after(() => platform.dispose());
    const db = platform.env.DB;
    await migrate(db,1,15);
    await apply(db,'tests/fixtures/v1.sql');
    const run = (sql: string) => db.prepare(sql).run();
    await run("UPDATE photos SET date_taken=CASE id WHEN 'p' THEN '2026-03-01' ELSE '2026-01-01' END");
    await migrate(db,16);
    const stats = async (id='roll') => (await db.prepare(`SELECT public_exposure_count, public_first_date,
        public_last_date, total_exposure_count, total_first_date, total_last_date FROM rolls WHERE id=?`).bind(id).raw())[0];
    const jan = '2026-01-01', mar = '2026-03-01';
    const empty = [0,null,null,0,null,null];
    assert.deepEqual(await stats(),[1,mar,mar,2,jan,mar]);
    await run("UPDATE photos SET status='published',published_at=CURRENT_TIMESTAMP WHERE id='r'");
    assert.deepEqual(await stats(),[2,jan,mar,3,jan,mar]);
    await run("UPDATE photos SET visibility='private' WHERE id='p'");
    assert.deepEqual(await stats(),[1,jan,jan,3,jan,mar]);
    await run("UPDATE photos SET date_taken=NULL WHERE id='p'");
    assert.deepEqual(await stats(),[1,jan,jan,3,jan,jan]);
    await run("INSERT INTO rolls(id,name,camera_id,film_stock_id) VALUES('other','002','camera','film')");
    assert.deepEqual(await stats('other'),empty);
    await run("UPDATE photos SET roll_id='other' WHERE id='r'");
    assert.deepEqual(await stats(),[0,null,null,2,jan,jan]);
    assert.deepEqual(await stats('other'),[1,jan,jan,1,jan,jan]);
    await run("UPDATE photos SET status='archived' WHERE id='q'");
    assert.deepEqual(await stats(),[0,null,null,1,null,null]);
    await run("DELETE FROM photos WHERE id='r'");
    assert.deepEqual(await stats('other'),empty);
});
