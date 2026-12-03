import { readFileSync } from 'node:fs';
import { derivePasswordHash, encodeHex, maxPasswordBytes } from '../src/lib/friends/password.ts';

const password = readFileSync(0, 'utf8').replace(/\r?\n$/, '');
const bytes = Buffer.byteLength(password, 'utf8');
if (bytes < 16 || bytes > maxPasswordBytes) {
    console.error(`Use a strong passphrase between 16 and ${maxPasswordBytes} UTF-8 bytes.`);
    process.exitCode = 1;
} else {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await derivePasswordHash(password, salt);
    console.log(`pbkdf2-sha256$100000$${encodeHex(salt)}$${encodeHex(new Uint8Array(hash))}`);
}
