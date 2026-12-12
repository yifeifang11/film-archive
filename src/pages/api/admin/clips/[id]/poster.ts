import { env } from 'cloudflare:workers';
import { adminApi, adminJson } from '../../../../../lib/admin/access';
import { replacePoster, retryPoster } from '../../../../../lib/clips/poster';

export const prerender = false;
export const POST = adminApi(async ({ request, params }) =>
    adminJson(await replacePoster(env,params.id ?? '',request)));
export const PATCH = adminApi(async ({ params }) =>
    adminJson(await retryPoster(env,params.id ?? '')));
