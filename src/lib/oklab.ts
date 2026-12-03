export function toOklab(red: number, green: number, blue: number) {
    const [r, g, b] = [red, green, blue].map((channel) => {
        const srgb = channel / 255;
        return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    });
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return {
        lab_l: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        lab_a: 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        lab_b: 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    };
}
