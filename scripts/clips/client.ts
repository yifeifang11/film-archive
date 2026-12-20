import { PutObjectCommand, S3Client, S3ServiceException } from '@aws-sdk/client-s3';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseEnv } from 'node:util';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { loadEnvFile } from 'node:process';
import { clipAssetKey } from '../../src/lib/clips/assets.ts';
import { encoding, mime, type Manifest, type Reservation, type Selection } from '../../src/lib/clips/selection.ts';
import type { ClipAsset } from '../../src/lib/clips/types.ts';

export interface ClipClient {
    local?: boolean;
    staging?: boolean;
    request(selection: Selection, final?: { id: string; assets: Manifest }): Promise<Reservation>;
    put(reservation: Reservation, variant: ClipAsset, path: string, expected: Manifest[ClipAsset]): Promise<void>;
}

export function createClipClient(staging = false): ClipClient {
    const file = staging ? '.wrangler/staging/ingest.env' : '.env.ingest';
    if (!staging && existsSync(file)) loadEnvFile(file);
    // Staging must never inherit production credentials or destinations.
    const env = staging ? parseEnv(readFileSync(file,'utf8')) : process.env;
    function required(name: string) {
        const value = env[name]?.trim();
        if (!value) throw new Error(`Set ${name} in ${file} before pushing clips.`);
        return value;
    }
    const url = new URL(required('CLIP_INGEST_URL'));
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash
        || url.pathname !== '/api/admin/clips/ingest') throw new Error('Expected an HTTPS clip ingestion endpoint.');
    const token = required('CLIP_INGEST_TOKEN');
    const account = required('R2_ACCOUNT_ID');
    if (/\s/.test(token) || !/^[a-f\d]{32}$/i.test(account)) throw new Error('Invalid clip ingestion credentials.');
    const buckets = { public: required('CLIP_R2_PUBLIC_BUCKET'), private: required('CLIP_R2_PRIVATE_BUCKET') };
    if (buckets.public === buckets.private || Object.values(buckets).some(name =>
        !/^[a-z0-9-]{3,63}$/.test(name) || ['film-archive-public','film-archive-private'].includes(name))) {
        throw new Error('Configure separate clip buckets, distinct from photo storage.');
    }
    const headers: Record<string,string> = { Authorization:'Bearer ' + token, 'Content-Type':'application/json' };
    if (staging) {
        if (url.href !== 'https://staging.7seconds.space/api/admin/clips/ingest'
            || buckets.public !== 'film-archive-staging-clips-public'
            || buckets.private !== 'film-archive-staging-clips-private') throw new Error('Unexpected staging destination.');
        try {
            headers['cf-access-token'] = execFileSync('cloudflared',['access','token','--app',url.origin],{
                encoding:'utf8',stdio:['ignore','pipe','ignore'],
            }).trim();
        } catch {
            throw new Error('Sign in with cloudflared access login --quiet https://staging.7seconds.space');
        }
    }
    const s3 = new S3Client({
        // R2 accepts one checksum per PUT. Keep the explicit Content-MD5 below.
        requestChecksumCalculation: "WHEN_REQUIRED",
        region: 'auto', endpoint: `https://${account}.r2.cloudflarestorage.com`,
        credentials: { accessKeyId: required('CLIP_R2_ACCESS_KEY_ID'), secretAccessKey: required('CLIP_R2_SECRET_ACCESS_KEY') },
    });
    return {
        staging,
        async request(selection,final) {
            const response = await fetch(url, {
                method:'POST', redirect:'error', signal:AbortSignal.timeout(60_000),
                headers,
                body:JSON.stringify({ action: final ? 'finalize' : 'reserve', selection, ...final }),
            });
            const body = await response.json().catch(() => null);
            if (!response.ok) throw new Error(`Clip API ${response.status}: ${body?.error ?? 'request failed'}`);
            if (!body || !/^[a-f0-9-]{36}$/.test(body.id) || (final && body.id !== final.id)
                || !['public','private'].includes(body.visibility)
                || !['existing',final ? 'draft' : 'processing'].includes(body.status)
                || (body.status !== 'existing' && body.visibility !== selection.visibility)) {
                throw new Error('Unexpected clip API response.');
            }
            // Older Workers only reserve three keys. Never upload an untracked fourth object.
            return { ...body, firstFrame: body.firstFrame === true };
        },
        async put(reservation,variant,path,expected) {
            const data = await readFile(path);
            if (data.length !== expected.bytes || createHash('sha256').update(data).digest('hex') !== expected.checksum) {
                throw new Error('Local asset changed after verification.');
            }
            try {
                await s3.send(new PutObjectCommand({
                    Bucket:buckets[reservation.visibility], Key:clipAssetKey(reservation.id,encoding,variant),
                    Body:data, ContentType:mime[variant], IfNoneMatch:'*',
                    ContentMD5:createHash('md5').update(data).digest('base64'),
                }), { abortSignal:AbortSignal.timeout(120_000) });
            } catch (error) {
                // Finalization verifies SHA-256 even after a precondition conflict.
                if (!(error instanceof S3ServiceException && error.$metadata.httpStatusCode === 412)) throw error;
            }
        },
    };
}
