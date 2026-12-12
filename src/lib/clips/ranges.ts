// Only a matching strong ETag can satisfy an explicit If-Range validator.
export function byteRange(headers: Headers, size: number, etag: string) {
    const value = headers.get('Range');
    if (value === null || (headers.has('If-Range') && headers.get('If-Range') !== etag)) return null;
    const match = /^bytes=(\d*)-(\d*)$/i.exec(value);
    if (!match || (!match[1] && !match[2])) return 'invalid';
    const first = Number(match[1]);
    const last = Number(match[2]);
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return 'invalid';
    const offset = match[1] ? first : Math.max(0, size - last);
    const end = match[1] && match[2] ? Math.min(last, size - 1) : size - 1;
    if (offset > end) return 'invalid';
    return { offset, length: end - offset + 1 };
}

export function precondition(headers: Headers, etag: string) {
    const match = headers.get('If-Match');
    if (match !== null && !match.split(',').some(t => t.trim() === '*' || t.trim() === etag)) return 412;
    const none = headers.get('If-None-Match');
    if (none?.split(',').some(t => t.trim() === '*' || t.trim().replace(/^W\//,'') === etag)) return 304;
    return null;
}
