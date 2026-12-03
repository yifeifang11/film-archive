import { env } from 'cloudflare:workers';
import type { PhotoStatus } from './types';

export function getPhotoStorage(id: string | undefined) {
    return env.DB.prepare('SELECT visibility, status, small_key, medium_key, large_key FROM photos WHERE id = ?')
        .bind(id).first<{
            visibility: 'public' | 'private';
            status: PhotoStatus;
            small_key: string | null;
            medium_key: string | null;
            large_key: string | null;
        }>();
}
