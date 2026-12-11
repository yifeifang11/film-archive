import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { promisify } from 'node:util';
import type { Selection } from '../../src/lib/clips/selection.ts';

const exec = promisify(execFile);
export async function run(tool: string, args: string[]) {
    const { stdout, stderr } = await exec(tool, args, { maxBuffer: 32 * 1024 * 1024, timeout: 600_000 });
    if (tool === 'ffprobe' && stderr.trim()) throw new Error(stderr);
    return stdout;
}

export async function preflight() {
    for (const tool of ['ffmpeg','ffprobe','exiftool']) {
        try {
            const report = await run(tool, tool === 'exiftool' ? ['-ver'] :
                tool === 'ffmpeg' ? ['-hide_banner','-encoders'] : ['-version']);
            if (tool === 'ffmpeg' && (!/\blibx264\b/.test(report) || !/\baac\b/.test(report))) {
                throw new Error('libx264 and AAC encoders required');
            }
        } catch (error) {
            throw new Error(`Install ${tool} on PATH. ${error}`);
        }
    }
    try {
        const { default: sharp } = await import('sharp');
        if (!sharp.format.webp.output.buffer) throw new Error('WebP unavailable');
    } catch (error) {
        throw new Error(`Run npm ci with Sharp WebP support. ${error}`);
    }
}

export async function sha256(path: string) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    return hash.digest('hex');
}

export function withinFrame(seconds: number, expectedMs: number) {
    return Math.abs(seconds * 1000 - expectedMs) <= 20;
}

export async function inspect(path: string, mode: 'source' | 'full' | 'preview') {
    const output = mode !== 'source';
    const preview = mode === 'preview';
    const rate = preview ? 25 : 50;
    const info = JSON.parse(await run('ffprobe', ['-v','error','-of','json','-show_streams','-show_format',
        ...(output ? ['-count_frames'] : []), path]));
    const video = info.streams.find((s: { codec_type: string }) => s.codec_type === 'video');
    const audio = info.streams.find((s: { codec_type: string }) => s.codec_type === 'audio');
    const frames = Number(video?.nb_frames);
    const durationMs = frames * 1000 / rate;
    if (!video || !info.format.format_name.split(',').includes('mp4') || info.streams.length !== (audio ? 2 : 1)
        || video.codec_name !== 'h264' || video.width !== (preview ? 640 : 1920) || video.height !== (preview ? 360 : 1080)
        || video.avg_frame_rate !== rate + '/1' || video.r_frame_rate !== rate + '/1'
        || video.pix_fmt !== 'yuv420p' || video.field_order !== 'progressive' || video.color_range !== 'tv'
        || [video.color_space,video.color_transfer,video.color_primaries].some(tag => tag !== 'bt709')
        || (video.sample_aspect_ratio && video.sample_aspect_ratio !== '1:1')
        || video.side_data_list?.some((s: { rotation?: number }) => s.rotation)
        || !Number.isSafeInteger(frames) || Number(video.start_time) !== 0
        || Number(video.duration) !== durationMs / 1000 || durationMs < 7000
        || (output && (durationMs !== 7000 || Number(video.nb_read_frames) !== frames))) {
        throw new Error(`Unsupported, short or incomplete ${mode} video. Expected progressive BT.709 H.264 at ${rate} fps.`);
    }
    // Audio/container rounding may differ by at most one 50 fps frame.
    if (audio && (preview || audio.codec_name !== 'aac' || audio.profile !== 'LC'
        || audio.channels !== 2 || audio.sample_rate !== '48000' || !withinFrame(Number(audio.start_time),0)
        || !withinFrame(Number(audio.duration),durationMs))) {
        throw new Error('Expected synchronized 48 kHz stereo AAC-LC on source/full only.');
    }
    if (!withinFrame(Number(info.format.duration),durationMs)
        || Number(info.format.size) !== (await stat(path)).size) throw new Error('Container timing or size mismatch.');

    // Presentation timestamps can be out of decode order for B frames.
    const pts = await run('ffprobe', ['-v','error','-select_streams','v:0','-show_entries','packet=pts',
        '-of','default=nw=1:nk=1',path]);
    const ticks = pts.trim().split('\n').map(Number).sort((a,b) => a-b);
    const [num,den] = video.time_base.split('/').map(Number);
    if (ticks.length !== frames || ticks.some((tick,i) => tick * num * rate !== i * den)) {
        throw new Error('Irregular or missing video timestamps.');
    }
    return { durationMs, hasAudio: Boolean(audio) };
}

export async function sourceInfo(path: string): Promise<Omit<Selection,'startFrame'|'visibility'>> {
    if (extname(path).toLowerCase() !== '.mp4') throw new Error('Expected an MP4 source.');
    const before = await stat(path,{ bigint:true });
    const streams = await inspect(path,'source');
    const [tags] = JSON.parse(await run('exiftool', ['-j','-Make','-Model','-DateTimeOriginal','-TimeZone','-OffsetTimeOriginal',path]));
    const checksum = await sha256(path);
    const after = await stat(path,{ bigint:true });
    if (before.ino !== after.ino || before.mtimeNs !== after.mtimeNs || before.size !== after.size) {
        throw new Error('Source changed during inspection.');
    }
    return { ...streams, filename: basename(path), checksum,
        make: tags.Make ?? null, model: tags.Model ?? null, recordedAt: tags.DateTimeOriginal ?? null,
        timezone: tags.OffsetTimeOriginal ?? tags.TimeZone ?? null };
}
