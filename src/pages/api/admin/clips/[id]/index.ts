import { editClip } from '../../../../../lib/clips/admin';
import { readAdminForm } from '../../../../../lib/admin/input';
import { env } from 'cloudflare:workers';
import { adminApi, adminJson } from '../../../../../lib/admin/access';
import { changeClip } from '../../../../../lib/clips/storage-operations';

export const prerender = false;
export const DELETE = adminApi(async ({ params }) =>
    adminJson(await changeClip(env,params.id ?? '','delete')));

export const PATCH = adminApi(async ({ request, params }) =>
    adminJson(await editClip(env.DB,params.id ?? '',await readAdminForm(request))));
