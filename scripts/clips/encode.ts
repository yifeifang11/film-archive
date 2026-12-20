import { open, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inspect, run, sha256 } from './probe.ts';
import { validStart, variants, type Manifest, type Selection } from '../../src/lib/clips/selection.ts';
import { filenames as files } from '../../src/lib/clips/assets.ts';
import { firstFrame } from './first-frame.ts';
export { files };

export async function encode(path: string, dir: string, selection: Selection) {
    if (!validStart(selection.startFrame, selection.durationMs)) throw new Error('Invalid seven-second interval.');
    const start = selection.startFrame / 50;
    const input = (time: number) => ['-nostdin','-v','error','-xerror','-y','-ss',time.toFixed(3),'-i',path];
    const strip = ['-map_metadata','-1','-map_chapters','-1'];
    for (const variant of ['full','preview'] as const) {
        const preview = variant === 'preview';
        const audio = !preview && selection.hasAudio
            ? ['-map','0:a:0','-c:a','aac','-profile:a','aac_low','-b:a','128k','-ac','2','-ar','48000'] : ['-an'];
        await run('ffmpeg', [...input(start),'-t','7','-map','0:v:0',...audio,...strip,
            '-vf', preview ? 'trim=end_frame=350,framestep=2,scale=640:360' : 'trim=end_frame=350',
            '-fps_mode','passthrough','-c:v','libx264','-crf','28','-preset','slow',
            '-pix_fmt','yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
            '-color_range','tv','-movflags','+faststart',join(dir,files[variant])]);
    }
    await writeFile(join(dir,files.first),await firstFrame(join(dir,files.full)));
    const still = join(dir,'frame.png');
    await run('ffmpeg', [...input(start + 3.5),'-map','0:v:0',...strip,'-frames:v','1','-update','1',
        '-vf','scale=640:360',still]);
    const { default: sharp } = await import('sharp');
    try {
        await sharp(still).webp({ quality: 85 }).toFile(join(dir,files.poster));
    } finally {
        await unlink(still);
    }
}

export async function verify(dir: string, selection: Selection): Promise<Manifest> {
    const { default: sharp } = await import('sharp');
    const limit = Number(process.env.CLIP_MAX_ASSET_BYTES ?? 128 * 1024 * 1024);
    if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error('Invalid CLIP_MAX_ASSET_BYTES.');
    const manifest = {} as Manifest;
    for (const variant of variants) {
        const path = join(dir,files[variant]);
        const bytes = (await stat(path)).size;
        if (!bytes || bytes > limit) throw new Error(`Review ${variant} size (${bytes} bytes) and CLIP_MAX_ASSET_BYTES.`);
        if (variant === 'poster' || variant === 'first') {
            const width = variant === 'first' ? 1920 : 640;
            const image = sharp(path);
            const meta = await image.metadata();
            if (meta.format !== 'webp' || meta.width !== width || meta.height !== width * 9 / 16 || meta.exif || meta.xmp || meta.pages) {
                throw new Error('Invalid WebP size or embedded metadata.');
            }
            await image.stats();
        } else {
            const { hasAudio } = await inspect(path,variant);
            if (hasAudio !== (variant === 'full' && selection.hasAudio)) throw new Error('Audio presence mismatch.');
            const file = await open(path,'r');
            try {
                const header = Buffer.alloc(Math.min(bytes,64 * 1024));
                await file.read(header);
                if (!header.includes('moov') || (header.includes('mdat') && header.indexOf('mdat') < header.indexOf('moov'))) {
                    throw new Error('Fast-start MP4 required.');
                }
            } finally { await file.close(); }
        }
        manifest[variant] = { bytes, checksum: await sha256(path) };
    }
    return manifest;
}
