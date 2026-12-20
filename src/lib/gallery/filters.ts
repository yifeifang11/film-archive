const filterKeys = ['q', 'camera', 'film', 'roll', 'fromDate', 'toDate', 'color', 'location'] as const;
export type GalleryFilters = Partial<Record<typeof filterKeys[number], string>> & { people?: string[]; media?: 'all' | 'photos' | 'clips' };

export function isGallerySearch(params: URLSearchParams, filters: GalleryFilters) {
    return Boolean(params.get('sort')?.trim()) || Object.keys(filters).length > 0
        || filterKeys.some((key) => Boolean(params.get(key)?.trim()));
}

const galleryColors = [
    { value: 'red', label: 'Red', hex: 'b54b43' },
    { value: 'orange', label: 'Orange', hex: 'cc773f' },
    { value: 'yellow', label: 'Yellow', hex: 'd8ad4c' },
    { value: 'green', label: 'Green', hex: '618652' },
    { value: 'teal', label: 'Teal', hex: '488f87' },
    { value: 'blue', label: 'Blue', hex: '4e79aa' },
    { value: 'purple', label: 'Purple', hex: '845c97' },
    { value: 'pink', label: 'Pink', hex: 'c98295' },
    { value: 'brown', label: 'Brown', hex: '805d42' },
    { value: 'gray', label: 'Gray', hex: '808080' },
    { value: 'white', label: 'White', hex: 'f2f0eb' },
    { value: 'black', label: 'Black', hex: '252420' },
];

function isDate(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function getGalleryFilters(params: URLSearchParams, friend = false): GalleryFilters {
    const filters: GalleryFilters = {};
    for (const key of filterKeys) {
        const value = params.get(key)?.trim();
        if (!value || value.length > (key === 'location' ? 300 : 160)) continue;
        if ((key === 'fromDate' || key === 'toDate') && !isDate(value)) continue;
        if (key === 'color') {
            const hex = value.toLowerCase().replace(/^#/, '');
            const color = /^[0-9a-f]{6}$/.test(hex) ? hex : galleryColors.find((preset) => preset.value === hex)?.hex;
            if (color) filters.color = color;
            continue;
        }
        filters[key] = value;
    }
    if (friend) {
        const people = [...new Set(params.getAll('person').filter((id) =>
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)))];
        if (people.length) filters.people = people;
    }
    const media = params.get('media');
    if (media === 'all' || media === 'photos' || media === 'clips') filters.media = media;
    if (filters.film || filters.roll || filters.color) {
        filters.media = 'photos';
        delete filters.location;
    } else if (filters.location) filters.media = 'clips';
    return filters;
}

export function filterQuery(filters: GalleryFilters) {
    const params = new URLSearchParams();
    for (const key of filterKeys) {
        const value = filters[key];
        if (value) params.set(key, value);
    }
    if (filters.media) params.set('media', filters.media);
    for (const id of filters.people ?? []) params.append('person', id);
    return params;
}
