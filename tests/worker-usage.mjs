// Miniflare entry only. Count actual reads on selected public routes without deployed telemetry.
import { withEnv } from 'cloudflare:workers';
import worker from './entry.mjs';

export default {
    async fetch(request, env, ctx) {
        if (!request.headers.has('X-Test-Usage')) return worker.fetch(request,env,ctx);
        const usage = { queries:0, rows:0, gets:0 };
        function measure(statement) {
            async function all() {
                const result = await statement.all();
                usage.queries++;
                usage.rows += result.meta.rows_read;
                return result;
            }
            return {
                bind: (...args) => measure(statement.bind(...args)),
                all,
                // D1 first() omits rows_read. These probes use only single-row queries.
                async first(column) {
                    const row = (await all()).results[0];
                    return row && column ? row[column] : row ?? null;
                },
            };
        }
        const bucket = binding => ({
            get(...args) {
                usage.gets++;
                return binding.get(...args);
            },
        });
        const bindings = {
            ...env,
            DB:{prepare:sql => measure(env.DB.prepare(sql))},
            PUBLIC_CLIPS:bucket(env.PUBLIC_CLIPS),
            PHOTOS_PUBLIC:bucket(env.PHOTOS_PUBLIC),
        };
        const response = await withEnv(bindings,() => worker.fetch(request,bindings,ctx));
        const measured = new Response(response.body,response);
        measured.headers.set('X-Test-Usage',JSON.stringify(usage));
        return measured;
    },
};
