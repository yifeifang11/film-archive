import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, relative, resolve } from 'node:path';
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { extractColorsFromImageData } from 'extract-colors';
import sharp from 'sharp';
import { toOklab } from '../src/lib/oklab.ts';
import { photoVariants } from '../src/lib/photo-variants.ts';

type Scan = {
    path: string;
    visibility: 'public' | 'private';
};

const supportedExtensions = new Set(['.jpg', '.jpeg', '.png', '.tif', '.tiff', '.webp']);
const usage = 'Usage: npm run upload -- [--dry-run | --push] <roll-directory>';

async function scanFolder(directory: string, visibility: Scan['visibility']): Promise<Scan[]> {
    const entries = await readdir(directory, { withFileTypes: true });
    return entries
        .filter((entry) => entry.isFile() && supportedExtensions.has(extname(entry.name).toLowerCase()))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((entry) => ({ path: join(directory, entry.name), visibility }));
}

async function processScan(original: Buffer) {
    const image = sharp(original).autoOrient().toColourspace('srgb');
    const { autoOrient: { width, height } } = await image.metadata();

    const { data, info } = await image.clone()
        .resize(128, 128, { fit: 'inside', withoutEnlargement: true })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    const pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
    const colors = extractColorsFromImageData({ data: pixels, width: info.width, height: info.height }, {
        pixels: info.width * info.height,
    });
    const palette = colors.sort((a, b) => b.area - a.area).slice(0, 6)
        .map(({ hex, area, red, green, blue }, rank) => ({
            hex,
            proportion: area,
            rank,
            ...toOklab(red, green, blue),
        }));

    const files = [];
    for (const variant of photoVariants) {
        const webp = await image.clone()
            .resize({ width: variant.width, withoutEnlargement: true })
            .webp({ quality: 88 })
            .toBuffer();
        files.push({ size: variant.size, data: webp });
    }

    return { width, height, palette, files };
}

async function saveLocally(
    output: string,
    source: string,
    metadata: { id: string; visibility: Scan['visibility'] },
    files: Awaited<ReturnType<typeof processScan>>['files'],
) {
    const directory = join(output, metadata.visibility, metadata.id);
    await mkdir(directory, { recursive: true });
    for (const { size, data } of files) {
        await writeFile(join(directory, `${size}.webp`), data);
    }
    await writeFile(join(directory, 'metadata.json'), JSON.stringify({ ...metadata, source }, null, 2) + '\n');
}

async function main() {
    const { values, positionals } = parseArgs({
        allowPositionals: true,
        options: {
            'dry-run': { type: 'boolean' },
            push: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' },
        },
    });
    if (values.help) {
        console.log(usage);
        return;
    }
    if (positionals.length !== 1 || (values['dry-run'] && values.push)) throw new Error(usage);

    const directory = resolve(positionals[0]);
    const entries = await readdir(directory, { withFileTypes: true });
    const publicScans = await scanFolder(directory, 'public');
    const privateScans = entries.some((entry) => entry.name === 'private' && entry.isDirectory())
        ? await scanFolder(join(directory, 'private'), 'private')
        : [];
    const scans = [...publicScans, ...privateScans];
    console.log(`${publicScans.length} public and ${privateScans.length} private scans.`);
    for (const scan of scans) {
        console.log(`  ${scan.visibility}  ${JSON.stringify(relative(directory, scan.path))}`);
    }
    if (values['dry-run'] || scans.length === 0) return;

    const client = values.push ? (await import('./ingest-client.ts')).createIngestClient() : null;
    const prompt = createInterface({ input: stdin, output: stdout });
    const question = client
        ? `Upload WebPs to R2 and register drafts via ${client.destination}? [y/N] `
        : 'Generate local WebP files and palettes? [y/N] ';
    const answer = await prompt.question(question)
        .finally(() => prompt.close());
    if (!/^y(es)?$/i.test(answer.trim())) return;

    const output = client ? null : await mkdtemp(join(tmpdir(), 'film-archive-ingest-'));
    if (output) console.log(`Local output: ${output}`);
    const privateChecksums = new Set<string>();
    let completed = 0;
    let skipped = 0;
    let failed = 0;
    // Register private copies first so identical files in the public folder stay private.
    for (const scan of client ? [...privateScans, ...publicScans] : scans) {
        const source = relative(directory, scan.path);
        try {
            const original = await readFile(scan.path);
            const checksum = createHash('sha256').update(original).digest('hex');
            if (client && scan.visibility === 'private') privateChecksums.add(checksum);
            if (client && scan.visibility === 'public' && privateChecksums.has(checksum)) {
                throw new Error('An identical scan is marked private in this roll.');
            }

            const { files, ...image } = await processScan(original);
            const metadata = { id: randomUUID(), visibility: scan.visibility, checksum, ...image };
            if (client) {
                const result = await client.upload(metadata, files);
                if (result === 'skipped') {
                    skipped++;
                    console.log(`Skipped ${JSON.stringify(source)} (already registered).`);
                    continue;
                }
                console.log(`Uploaded ${JSON.stringify(source)} as a ${scan.visibility} draft.`);
            } else if (output) {
                await saveLocally(output, source, metadata, files);
            }
            completed++;
        } catch (error) {
            failed++;
            console.error(`Failed ${JSON.stringify(source)}: ${error instanceof Error ? error.message : error}`);
        }
    }
    if (client) {
        console.log(`${completed} uploaded, ${skipped} skipped, ${failed} failed.`);
        if (failed) console.log('After fixing the reported errors, rerun the same command to resume unfinished uploads.');
    } else {
        console.log(`Processed ${completed} of ${scans.length} scans. ${failed} failed.`);
    }
    if (failed) process.exitCode = 1;
}

main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
});
