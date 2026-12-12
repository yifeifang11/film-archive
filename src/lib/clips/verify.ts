import type { Manifest } from './selection.ts';

export async function matches(bucket: R2Bucket, key: string, type: string, expected: Manifest['full']) {
    const object = await bucket.head(key);
    if (!object || object.size !== expected.bytes || object.httpMetadata?.contentType !== type) return false;
    let hash = object.checksums.sha256;
    if (!hash) {
        // Some S3 writes expose only an ETag. Verify the actual stream in that case.
        const data = await bucket.get(key, { onlyIf: { etagMatches: object.etag } });
        if (!data || !('body' in data)) return false;
        const stream = new crypto.DigestStream('SHA-256');
        await data.body.pipeTo(stream);
        hash = await stream.digest;
    }
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('') === expected.checksum;
}
