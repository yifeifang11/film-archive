import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { preflight, sourceInfo } from './clips/probe.ts';
import { processSelection } from './clips/process.ts';
import { captureTime, validStart, type Selection } from '../src/lib/clips/selection.ts';

const usage = 'npm run upload:clips -- --selector [--local | --push] FILE_OR_DIRECTORY\nnpm run upload:clips -- [--dry-run | --process | --push [--staging]] --select FRAME:private [--select FRAME:public ...] FILE.mp4';

async function main() {
    const { values, positionals } = parseArgs({ allowPositionals:true, options: {
        selector:{ type:'boolean' }, local:{ type:'boolean' }, select:{ type:'string',multiple:true }, 'dry-run':{ type:'boolean' },
        staging:{ type:'boolean' }, process:{ type:'boolean' }, push:{ type:'boolean' }, help:{ type:'boolean' },
    } });
    if (values.help) return console.log(usage);
    if (values.staging && (!values.push || values.selector)) throw new Error(usage);
    if (values.local && (!values.selector || values.push)) throw new Error(usage);
    if (values.selector) {
        if (positionals.length !== 1 || values.select || values.process || values['dry-run']) throw new Error(usage);
        await preflight();
        const { startSelector } = await import('./clips/selector/server.ts');
        const { url } = await startSelector(resolve(positionals[0]),resolve('.clip-work'),values.push,values.local);
        console.log('Open',url,'in your browser. Press Ctrl+C to stop.');
        console.log(values.local ? 'Local draft import enabled. Remote upload disabled.' : values.push ? 'Draft upload enabled after review.' : 'Local processing only.');
        return;
    }
    if (positionals.length !== 1 || !values.select?.length || [values['dry-run'],values.process,values.push].filter(Boolean).length > 1) {
        throw new Error(usage);
    }
    const path = resolve(positionals[0]);
    await preflight();
    const source = await sourceInfo(path);
    const seen = new Set<number>();
    const selections: Selection[] = values.select.map(value => {
        const match = /^(\d+):(public|private)$/.exec(value);
        const startFrame = Number(match?.[1]);
        if (!match || !validStart(startFrame,source.durationMs)) throw new Error('Invalid seven-second selection: ' + value);
        if (seen.has(startFrame)) throw new Error('Duplicate start frame: ' + startFrame);
        seen.add(startFrame);
        return { ...source,startFrame,visibility:match[2] as Selection['visibility'] };
    });
    console.log(source.filename,source.make,source.model,source.recordedAt,source.timezone,'(date requires confirmation)');
    for (const selection of selections) {
        const start = selection.startFrame / 50;
        console.log(selection.visibility, 'frame',selection.startFrame,start,'to',start+7,'seconds',captureTime(selection));
    }
    if (!values.process && !values.push) return console.log('Dry run. No files written or uploaded.');
    const client = values.push ? (await import('./clips/client.ts')).createClipClient(values.staging) : undefined;
    const counts = { verified:0,draft:0,skipped:0,failed:0 };
    for (const selection of selections) {
        try {
            const result = await processSelection(path,selection,resolve('.clip-work'),client);
            counts[result.status as keyof typeof counts]++;
            console.log('Frame',selection.startFrame,result);
        } catch (error) {
            counts.failed++;
            console.error('Frame',selection.startFrame,'failed. Retry with the same selection.',String(error));
        }
    }
    console.log(counts);
    if (counts.failed) process.exitCode = 1;
}

main().catch(error => { console.error(String(error)); process.exitCode = 1; });
