import { extractColorsFromImageData } from 'extract-colors';
import type { Sharp } from 'sharp';
import { toOklab } from '../src/lib/oklab.ts';

export async function extractPalette(image: Sharp) {
    const { data, info } = await image.clone()
        .resize(256, 256, { fit: 'inside', withoutEnlargement: true })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    const pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
    const colors = extractColorsFromImageData({ data: pixels, width: info.width, height: info.height }, {
        pixels: info.width * info.height,
    });
    return colors.sort((a, b) => b.area - a.area).slice(0, 6)
        .map(({ hex, area, red, green, blue }, rank) => ({
            hex,
            proportion: area,
            rank,
            ...toOklab(red, green, blue),
        }));
}
