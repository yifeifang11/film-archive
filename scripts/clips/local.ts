import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { getPlatformProxy } from 'wrangler';
import { clipAssetKey } from '../../src/lib/clips/assets.ts';
import { clipIngest } from '../../src/lib/clips/ingest.ts';
import { encoding, mime } from '../../src/lib/clips/selection.ts';
import type { ClipClient } from './client.ts';

export async function openLocalImport(persist: true | { path: string } = true) {
    const { env, dispose } = await getPlatformProxy<Cloudflare.Env>({ persist, remoteBindings:false });
    const { DB, PUBLIC_CLIPS, PRIVATE_CLIPS } = env;
    const token = randomUUID();
    const client: ClipClient = {
        local:true,
        async request(selection,final) {
            // Invoke the same handler in-process. No network endpoint or deployed secret.
            const response = await clipIngest(new Request('http://localhost/api/admin/clips/ingest',{
                method:'POST', headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'},
                body:JSON.stringify({ action:final ? 'finalize' : 'reserve', selection, ...final }),
            }),{ DB, PUBLIC_CLIPS, PRIVATE_CLIPS, CLIP_INGEST_TOKEN:token, ADMIN_HOSTNAME:undefined });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error);
            return result;
        },
        async put(reservation,variant,path,expected) {
            const bucket = reservation.visibility === 'private' ? PRIVATE_CLIPS : PUBLIC_CLIPS;
            const data = await readFile(path);
            if (data.length !== expected.bytes) throw new Error('Local asset size changed.');
            // R2 checks the digest on write. Finalization also verifies any preexisting object.
            await bucket.put(clipAssetKey(reservation.id,encoding,variant),data,{
                sha256:expected.checksum, httpMetadata:{contentType:mime[variant]}, onlyIf:{etagDoesNotMatch:'*'},
            });
        },
    };
    return { client, dispose };
}
