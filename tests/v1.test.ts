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
    ].map(async table => (await db.prepare('SELECT * FROM ' + table + ' ORDER BY 1').all()).results));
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
