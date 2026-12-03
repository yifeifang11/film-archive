const encoder = new TextEncoder();
const iterations = 100_000;
export const maxPasswordBytes = 256;
const hashPattern = /^pbkdf2-sha256\$100000\$([0-9a-f]{32})\$([0-9a-f]{64})$/;

export function parsePasswordHash(hash: string | undefined) {
    return hash?.length === 118 ? hash.match(hashPattern) : null;
}

export function encodeHex(bytes: Uint8Array) {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function decodeHex(hex: string) {
    return Uint8Array.from(hex.match(/../g) ?? [], (byte) => parseInt(byte, 16));
}

export async function derivePasswordHash(password: string, salt: Uint8Array<ArrayBuffer>) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
}

export async function verifyPassword(password: string, hash: string | undefined) {
    const parts = parsePasswordHash(hash);
    if (!parts || !password || encoder.encode(password).length > maxPasswordBytes) return false;
    const actual = await derivePasswordHash(password, decodeHex(parts[1]));
    const subtle = crypto.subtle as SubtleCrypto & {
        timingSafeEqual(a: ArrayBuffer, b: Uint8Array<ArrayBuffer>): boolean;
    };
    return subtle.timingSafeEqual(actual, decodeHex(parts[2]));
}
