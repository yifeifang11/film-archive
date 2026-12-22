import { env } from 'cloudflare:workers';
import { photoVariants } from '../photo-variants';
import type { GalleryPhoto } from './photos';

type PhotoImage = Pick<GalleryPhoto, 'id' | 'visibility' | 'width' | 'small_key' | 'medium_key' | 'large_key'>;

export function imageUrl(photo: Pick<PhotoImage, 'id' | 'visibility'>, key: string) {
    const path = key.split('/').map(encodeURIComponent).join('/');
    if (photo.visibility === 'private') return `/private-media/${encodeURIComponent(photo.id)}/${path}`;
    const configured = env.PUBLIC_PHOTOS_BASE_URL?.trim();
    if (configured) {
        const base = URL.parse(configured);
        if (base?.protocol === 'https:' && !base.username && !base.password && !base.search && !base.hash) {
            return `${base.href.replace(/\/$/, '')}/${path}`;
        }
    }
    return `/media/${encodeURIComponent(photo.id)}/${path}`;
}

export function responsivePhoto(photo: PhotoImage, detail: boolean) {
    const candidates = new Map<number, string>();
    for (const { size, width } of photoVariants) {
        if (size === 'large' && !detail) continue;
        const actualWidth = Math.min(photo.width, width);
        if (!candidates.has(actualWidth)) {
            candidates.set(actualWidth, imageUrl(photo, photo[`${size}_key`]));
        }
    }
    return {
        src: imageUrl(photo, photo[detail ? 'large_key' : 'small_key']),
        srcset: [...candidates].map(([width, url]) => `${url} ${width}w`).join(', '),
    };
}
