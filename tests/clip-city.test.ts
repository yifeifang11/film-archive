import test from 'node:test';
import assert from 'node:assert/strict';
import { clipLocalTime } from '../src/lib/clips/city.ts';

const clip = {source_recorded_at:'2026:02:19 13:01:16',source_timezone:'+01:00',
    source_fps_num:50,source_fps_den:1,selection_start_frame:100};

test('city time starts from the original Paris clock and includes the excerpt offset', () => {
    assert.equal(clipLocalTime(clip,'America/Chicago'),'2026-02-19T06:01:18');
    assert.equal(clipLocalTime({...clip,source_recorded_at:'2026:07:01 00:01:00'},'America/New_York'),'2026-06-30T18:01:02');
    assert.equal(clipLocalTime({...clip,source_recorded_at:'2026:03:15 12:00:00'},'America/Chicago'),'2026-03-15T06:00:02');
    assert.equal(clipLocalTime({...clip,source_recorded_at:'2026:03:29 01:59:59'},'Europe/Paris'),'2026-03-29T03:00:01');
});

test('missing, nonexistent and ambiguous Paris times require review', () => {
    for (const source_recorded_at of [null,'2026:02:30 00:00:00','2026:03:29 02:00:00','2026:10:25 02:30:00']) {
        assert.equal(clipLocalTime({...clip,source_recorded_at,source_timezone:null},'Asia/Tokyo'),null);
    }
    const repeated = {...clip,source_recorded_at:'2026:10:25 02:30:00'};
    assert.equal(clipLocalTime(repeated,'Europe/London'),'2026-10-25T01:30:02');
    assert.equal(clipLocalTime({...repeated,source_timezone:'+02:00'},'Asia/Tokyo'),'2026-10-25T09:30:02');
});
