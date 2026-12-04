import { env } from 'cloudflare:workers';
import type { PhotoStatus } from './types';

export function getPhotoStorage(id: string | undefined) {
    return env.DB.prepare(`
        SELECT visibility, status, checksum, small_key, medium_key, large_key, target AS storage_action
        FROM photos LEFT JOIN photo_storage_operations ON photo_id = photos.id WHERE id = ?
    `)
        .bind(id).first<{
            visibility: 'public' | 'private';
            status: PhotoStatus;
            small_key: string | null;
            medium_key: string | null;
            large_key: string | null;
            checksum: string;
            storage_action: 'public' | 'private' | 'delete' | null;
        }>();
}
