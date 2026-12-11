import { readFileSync, readdirSync } from 'node:fs';
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler';

export async function localPlatform(environment?: 'admin') {
    return getPlatformProxy<Cloudflare.Env>({ environment, persist: false, remoteBindings: false });
}

export async function apply(db: D1Database, path: string) {
    const statements = unstable_splitSqlQuery(readFileSync(path, 'utf8'));
    await db.batch(statements.map(sql => db.prepare(sql)));
}

export async function migrate(db: D1Database, from = 1, to = 13) {
    for (const file of readdirSync('migrations').sort()) {
        const version = Number(file.slice(0, 4));
        if (version >= from && version <= to) await apply(db, 'migrations/' + file);
    }
}
