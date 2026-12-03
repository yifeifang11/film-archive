import { PutObjectCommand, S3Client, S3ServiceException } from '@aws-sdk/client-s3';
import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { photoVariantKey, photoVariants } from '../src/lib/photo-variants.ts';

type Photo = {
    id: string;
    checksum: string;
    visibility: 'public' | 'private';
    width: number;
    height: number;
    palette: unknown[];
};

type Variant = {
    size: typeof photoVariants[number]['size'];
    data: Buffer;
};

function requiredEnv(name: string) {
    const value = process.env[name]?.trim();
    if (!value) throw new Error(`Set ${name} before uploading.`);
    return value;
}

export function createIngestClient() {
    if (existsSync('.env.ingest')) loadEnvFile('.env.ingest');
    const url = new URL(requiredEnv('INGEST_URL'));
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
        throw new Error('INGEST_URL must be an HTTPS endpoint without credentials or query parameters.');
    }
    const token = requiredEnv('INGEST_TOKEN');
    if (/\s/.test(token)) throw new Error('INGEST_TOKEN must not contain whitespace.');
    const accountId = requiredEnv('R2_ACCOUNT_ID');
    if (!/^[a-f0-9]{32}$/i.test(accountId)) throw new Error('R2_ACCOUNT_ID must be a Cloudflare account ID.');
    const s3 = new S3Client({
        region: 'auto',
        endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
        credentials: {
            accessKeyId: requiredEnv('R2_ACCESS_KEY_ID'),
            secretAccessKey: requiredEnv('R2_SECRET_ACCESS_KEY'),
        },
    });

    async function request(action: 'reserve' | 'finalize', metadata: Photo) {
        const response = await fetch(url, {
            method: 'POST',
            redirect: 'error',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
                'User-Agent': 'film-archive-uploader/1.0',
            },
            body: JSON.stringify({ ...metadata, action }),
            signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok) {
            const body = await response.json().catch(() => null);
            const detail = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
                ? ` ${body.error}` : '';
            throw new Error(`Ingestion ${action} failed (HTTP ${response.status}).${detail}`);
        }
        const result = await response.json();
        if (!result || typeof result !== 'object' || !('id' in result)
            || typeof result.id !== 'string' || !/^[a-f0-9-]{36}$/.test(result.id) || !('status' in result)) {
            throw new Error('Unexpected response from the ingestion endpoint. Deploy the current Worker before uploading.');
        }
        return { id: result.id, status: result.status };
    }

    return {
        destination: url.origin,
        async upload(photo: Photo, variants: Variant[]) {
            const reservation = await request('reserve', photo);
            if (reservation.status === 'existing') return 'skipped';
            if (reservation.status !== 'processing') {
                throw new Error('The ingestion endpoint did not reserve the photo. Deploy the current Worker before uploading.');
            }
            const { id } = reservation;
            for (const variant of variants) {
                try {
                    await s3.send(new PutObjectCommand({
                        Bucket: `film-archive-${photo.visibility}`,
                        Key: photoVariantKey(id, photo.checksum, variant.size),
                        Body: variant.data,
                        ContentType: 'image/webp',
                        IfNoneMatch: '*',
                    }), { abortSignal: AbortSignal.timeout(120_000) });
                } catch (error) {
                    if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 412) continue;
                    throw error;
                }
            }
            const result = await request('finalize', { ...photo, id });
            if (result.id === id && result.status === 'draft') return 'uploaded';
            if (result.id === id && result.status === 'existing') return 'skipped';
            throw new Error('The ingestion endpoint did not confirm the draft.');
        },
    };
}
