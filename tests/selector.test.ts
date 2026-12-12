import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { startSelector } from '../scripts/clips/selector/server.ts';
import { run } from '../scripts/clips/probe.ts';

async function launch(input: string, work: string) {
    const { server, url } = await startSelector(input,work);
    const state = async () => (await fetch(url + '/state')).json();
    const { token } = await state();
    return {
        url, state,
        change(body: object, headers = {}) {
            return fetch(url + '/queue',{
                method:'POST',
                headers:{Origin:url,'Content-Type':'application/json','X-Selector-Token':token,...headers},
                body:JSON.stringify(body),
            });
        },
        async close() {
            const closed = once(server,'close');
            server.close();
            server.closeAllConnections();
            await closed;
        },
    };
}

test('selector limits local media to selected roots and protects mutations', async t => {
    const work = await mkdtemp(join(tmpdir(),'selector-'));
    t.after(() => rm(work,{recursive:true,force:true}));
    const root = join(work,'videos');
    await mkdir(join(root,'2026-08'),{ recursive:true });
    const file = join(root,'2026-08','test.MP4');
    const outside = join(work,'outside.mp4');
    await writeFile(file,'0123456789');
    await writeFile(outside,'other');
    await symlink(outside,join(root,'link.mp4'));
    const session = await launch(root,work);
    t.after(() => session.close());
    const state = await session.state();
    assert.deepEqual(state.files.map((f: {name:string}) => f.name),['2026-08/test.MP4']);
    assert.ok(!JSON.stringify(state).includes(work));
    const media = session.url + '/media/' + state.files[0].id;
    const head = await fetch(media,{method:'HEAD'});
    assert.equal(head.headers.get('content-length'),'10');
    assert.equal(head.headers.get('accept-ranges'),'bytes');
    for (const [range,expected] of [['1-3','123'],['8-','89'],['-3','789'],['9-100','9']]) {
        const response = await fetch(media,{headers:{Range:'bytes=' + range}});
        assert.equal(response.status,206);
        assert.equal(await response.text(),expected);
    }
    for (const range of ['10-','-0','-','0-1,4-6','5-3']) {
        const response = await fetch(media,{headers:{Range:'bytes=' + range}});
        assert.equal(response.status,416);
        assert.equal(response.headers.get('content-range'),'bytes */10');
    }
    assert.equal((await fetch(media,{headers:{Origin:'https://other.test'}})).status,403);
    assert.equal((await session.change({},{Origin:'https://other.test'})).status,403);
    assert.equal((await session.change({},{'X-Selector-Token':'bad'})).status,403);
    assert.equal((await fetch(session.url + '/media/%2e%2e%2foutside.mp4')).status,404);
    await rename(file,file+'.original');
    await symlink(outside,file);
    assert.equal((await fetch(media)).status,400);
});

test('selector persists edits, checks sources and resumes local processing after restart',
    {skip:!process.env.CLIP_TEST_SOURCE}, async t => {
    const work = await mkdtemp(join(tmpdir(),'selector-work-'));
    t.after(() => rm(work,{recursive:true,force:true}));
    const root = join(work,'sources');
    await mkdir(root);
    const path = join(root,'test.mp4');
    await run('ffmpeg',['-v','error','-i',process.env.CLIP_TEST_SOURCE!,'-an','-c:v','libx264',
        '-preset','ultrafast','-t','8','-movflags','+faststart',path]);
    let session = await launch(root,work);
    t.after(() => session.close());
    const first = await session.state();
    const file = first.files[0].id;
    const {stamp} = await (await fetch(session.url + '/info/' + file)).json();
    const save = {action:'save',file,stamp,startFrame:0,visibility:'private'};
    const change = async (data: object, expected = 200) => {
        const response = await session.change({revision:(await session.state()).revision,...data});
        const result = await response.json();
        assert.equal(response.status,expected,JSON.stringify(result));
        return result;
    };
    await change({...save,visibility:undefined},400);
    await change({...save,startFrame:0.1},400);
    await change({...save,startFrame:51},400);
    const added = await change(save);
    const id = added.items[0].id;
    await change({...save,visibility:'public'},400);
    await change({...save,revision:first.revision},400);
    await change({...save,startFrame:50,visibility:'public'});
    await change({...save,id,startFrame:1});
    await session.close();
    session = await launch(root,work);
    const restored = await session.state();
    assert.deepEqual(restored.items.map((i: {startFrame:number;visibility:string}) => [i.startFrame,i.visibility]),
        [[1,'private'],[50,'public']]);
    await change({action:'process'},400);
    const review = await change({action:'review'});
    await change({action:'push',review:review.review},400);
    await change({action:'remove',id});
    await change({action:'process',review:review.review},400);
    const plan = await change({action:'review'});
    const running = await change({action:'process',review:plan.review});
    assert.ok(running.busy);
    for (let i=0; i<300 && (await session.state()).busy; i++) await wait(100);
    assert.equal((await session.state()).items[0].status,'verified');
    await writeFile(path,'changed');
    await change({action:'review'},400);
});
