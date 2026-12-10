export type PhotoSort = 'newest' | 'oldest';

export function photoHref(id: string, sort: PhotoSort = 'newest', fromRoll = false, filters: GalleryFilters = {}, page = 1) {
    const params = filterQuery(filters);
    if (sort !== (fromRoll ? 'oldest' : 'newest')) params.set('sort', sort);
    if (fromRoll) params.set('from', 'roll');
    if (page > 1) params.set('page', String(page));
    const query = params.toString();
    return `/photos/${encodeURIComponent(id)}${query ? '?' + query : ''}`;
}

export function galleryHref(path: string, sort: PhotoSort, page = 1, filters: GalleryFilters = {}) {
    const params = filterQuery(filters);
    if (sort !== (path.startsWith('/rolls/') ? 'oldest' : 'newest')) params.set('sort', sort);
    if (page > 1) params.set('page', String(page));
    const query = params.toString();
    return query ? `${path}?${query}` : path;
}
import { filterQuery } from './filters';
import type { GalleryFilters } from './filters';

