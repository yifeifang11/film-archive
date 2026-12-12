import { env } from 'cloudflare:workers';
import { adminApi, adminJson } from '../../../../lib/admin/access';
import { listAdminClips } from '../../../../lib/clips/admin';

export const prerender = false;
export const GET = adminApi(async ({ url }) => adminJson(await listAdminClips(env.DB,url.searchParams)));
