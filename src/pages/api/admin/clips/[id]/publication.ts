import { env } from 'cloudflare:workers';
import { adminApi, AdminError, adminJson } from '../../../../../lib/admin/access';
import { readAdminForm } from '../../../../../lib/admin/input';
import { publishClip } from '../../../../../lib/clips/publication';
import { changeClip } from '../../../../../lib/clips/storage-operations';

export const prerender = false;
export const POST = adminApi(async ({ request, params }) => {
    const { action } = await readAdminForm(request);
    const id = params.id ?? '';
    if (action === 'publish') return adminJson(await publishClip(env,id));
    if (action === 'archive' || action === 'unpublish') return adminJson(await changeClip(env,id,action));
    throw new AdminError(400,'Choose publish, unpublish or archive.');
});
