import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';

const exec = promisify(execFile);

// Decode the delivered MP4 from its beginning, without seeking into the original recording.
export async function firstFrame(full: string) {
    const { stdout } = await exec('ffmpeg', [
        '-nostdin','-v','error','-xerror','-i',full,'-map','0:v:0','-frames:v','1',
        '-map_metadata','-1','-f','image2pipe','-c:v','png','pipe:1',
    ], {encoding:'buffer',maxBuffer:16 * 1024 * 1024,timeout:60_000});
    const {data,info} = await sharp(stdout).webp({quality:90}).toBuffer({resolveWithObject:true});
    if (info.width !== 1920 || info.height !== 1080) throw new Error('Expected a 1920×1080 opening frame.');
    return data;
}
