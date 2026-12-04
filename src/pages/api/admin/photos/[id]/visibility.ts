import { adminApi, AdminError, adminJson } from '../../../../../lib/admin/access';
import { readAdminForm } from '../../../../../lib/admin/input';
import { runStorageOperation } from '../../../../../lib/admin/storage-operations';

export const prerender = false;

export const PATCH = adminApi(async ({ request, params }) => {
    const { visibility } = await readAdminForm(request);
    if (visibility !== 'public' && visibility !== 'private') throw new AdminError(400, 'Choose public or private.');
    if (!params.id) throw new AdminError(404, 'Photo not found.');
    await runStorageOperation(params.id, visibility);
    return adminJson({ visibility });
});
