import { env } from 'cloudflare:workers';
import { adminApi, AdminError, adminJson } from '../../../../../lib/admin/access';
import { readAdminForm } from '../../../../../lib/admin/input';
import { changeClip } from '../../../../../lib/clips/storage-operations';

export const prerender = false;
export const PATCH = adminApi(async ({ request, params }) => {
    const { visibility } = await readAdminForm(request);
    if (visibility !== 'public' && visibility !== 'private') throw new AdminError(400,'Choose public or private.');
    return adminJson(await changeClip(env,params.id ?? '',visibility));
});
