export const photoVariants = [
    { size: 'small', width: 480 },
    { size: 'medium', width: 1200 },
    { size: 'large', width: 2400 },
] as const;

export function photoVariantKey(id: string, checksum: string, size: typeof photoVariants[number]['size']) {
    return `photos/${id}/${checksum}/${size}.webp`;
}
