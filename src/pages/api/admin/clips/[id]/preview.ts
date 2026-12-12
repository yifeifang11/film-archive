import { env } from 'cloudflare:workers';
import { adminApi, AdminError } from '../../../../../lib/admin/access';
import { adminPreview } from '../../../../../lib/clips/media';

export const prerender = false;
export const GET = adminApi(({ request, url, params }) => {
    if ([...url.searchParams.keys()].some(name => name !== 'variant') || url.searchParams.getAll('variant').length > 1) {
        throw new AdminError(400, 'Choose one clip variant.');
    }
    return adminPreview(env, request, params.id ?? '', url.searchParams.get('variant') ?? 'full');
});
export const HEAD = GET;
